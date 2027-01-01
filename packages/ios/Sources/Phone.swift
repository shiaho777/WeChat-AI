import AVFoundation
import CallKit
import PushKit
import UIKit
import WebKit

@main
final class Phone: UIResponder, UIApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate,
  PKPushRegistryDelegate, CXProviderDelegate
{
  var window: UIWindow?
  let host = LocalApp()
  let voice = Voice()
  let controller = CXCallController()
  var web: WKWebView!
  var provider: CXProvider!
  var pushes: PKPushRegistry!
  var token = ""
  var enabled = UserDefaults.standard.bool(forKey: "enabled")
  var ready = false
  var current: UUID?
  var call = ""
  var bound = false
  var answered = false
  var ended = ""
  var pending = false
  var answering = false
  var audioReady = false
  var queued: [String: [String: Any]] = [:]
  var systemRinging = false
  var expiry: Timer?
  var background = UIBackgroundTaskIdentifier.invalid
  func quiet(_ at: Double) -> Bool {
    guard let hours = UserDefaults.standard.dictionary(forKey: "quietHours"),
      let start = hours["start"] as? String, let end = hours["end"] as? String,
      start != end
    else { return false }
    let parts = Calendar.current.dateComponents(
      [.hour, .minute], from: Date(timeIntervalSince1970: at / 1000))
    guard let hour = parts.hour, let minute = parts.minute else { return false }
    let time = String(format: "%02d:%02d", hour, minute)
    return start < end ? time >= start && time < end : time >= start || time < end
  }
  var plans: [String: Double] {
    get { UserDefaults.standard.dictionary(forKey: "plans") as? [String: Double] ?? [:] }
    set { UserDefaults.standard.set(newValue, forKey: "plans") }
  }
  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    let config = CXProviderConfiguration()
    config.supportedHandleTypes = [.generic]
    config.includesCallsInRecents = false
    config.maximumCallsPerCallGroup = 1
    config.maximumCallGroups = 1
    provider = CXProvider(configuration: config)
    provider.setDelegate(self, queue: .main)
    pushes = PKPushRegistry(queue: .main)
    pushes.delegate = self
    if enabled { pushes.desiredPushTypes = [.voIP] }
    let root = UIViewController()
    root.view.backgroundColor = .systemBackground
    let w = UIWindow(frame: UIScreen.main.bounds)
    window = w
    w.rootViewController = root
    let cfg = WKWebViewConfiguration()
    cfg.allowsInlineMediaPlayback = true
    cfg.mediaTypesRequiringUserActionForPlayback = []
    cfg.userContentController.add(self, name: "SmallCalls")
    web = WKWebView(frame: .zero, configuration: cfg)
    root.view.addSubview(web)
    web.translatesAutoresizingMaskIntoConstraints = false
    NSLayoutConstraint.activate([
      web.leadingAnchor.constraint(equalTo: root.view.leadingAnchor),
      web.trailingAnchor.constraint(equalTo: root.view.trailingAnchor),
      web.topAnchor.constraint(equalTo: root.view.topAnchor),
      web.bottomAnchor.constraint(equalTo: root.view.bottomAnchor),
    ])
    web.scrollView.contentInsetAdjustmentBehavior = .never
    web.navigationDelegate = self
    w.makeKeyAndVisible()
    voice.event = { [weak self] op, id, data in self?.emit(op, id, data) }
    host.start { [weak self] ok in
      guard let self else { return }
      if ok {
        web.load(URLRequest(url: URL(string: host.origin + "/wechat")!))
      } else {
        web.loadHTMLString("<h2>本地服务未能启动，请重新打开应用。</h2>", baseURL: nil)
      }
    }
    return true
  }
  func webView(
    _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    let url = action.request.url
    if action.navigationType == .linkActivated, action.sourceFrame.isMainFrame,
      let url, url.scheme == "https", url.host == "github.com" {
      decisionHandler(.cancel)
      UIApplication.shared.open(url)
      return
    }
    let local = url?.host == "127.0.0.1" && url?.port == 49732 && url?.scheme == "http"
    decisionHandler(local || url?.absoluteString == "about:blank" ? .allow : .cancel)
  }
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    ready = false
    end(.failed)
    webView.reload()
  }
  func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
    ready = false
  }
  func emit(_ op: String, _ id: String = "", _ data: [String: Any] = [:]) {
    guard ready else { return }
    var value = data
    value["op"] = op
    value["id"] = id
    guard let bytes = try? JSONSerialization.data(withJSONObject: value),
      let json = String(data: bytes, encoding: .utf8)
    else { return }
    web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('small-call',{detail:\(json)}))")
  }
  func status() { emit("status", "", ["enabled": enabled && voice.allowed, "token": token]) }
  func applicationDidBecomeActive(_ application: UIApplication) { status() }
  func enable(_ on: Bool) {
    enabled = on
    UserDefaults.standard.set(on, forKey: "enabled")
    pushes.desiredPushTypes = on ? [.voIP] : []
    if !on {
      plans = [:]
      token = ""
    }
    status()
  }
  func userContentController(
    _ userContentController: WKUserContentController, didReceive message: WKScriptMessage
  ) {
    let source = message.frameInfo.securityOrigin
    guard source.host == "127.0.0.1", source.port == 49732, source.protocol == "http",
      message.frameInfo.isMainFrame,
      let raw = message.body as? String,
      let data = try? JSONSerialization.jsonObject(with: Data(raw.utf8)) as? [String: Any],
      let op = data["op"] as? String
    else { return }
    let id = data["id"] as? String ?? ""
    switch op {
    case "timer":
      let delay = min(65000, max(0, data["delay"] as? Double ?? 0))
      DispatchQueue.main.asyncAfter(deadline: .now() + delay / 1000) { self.emit("tick", id) }
    case "ready":
      ready = true
      if current != nil && !bound { emit("invite", call) }
      enable(data["enabled"] as? Bool == true)
    case "permit": voice.permit { self.enable(true) }
    case "disable": enable(false)
    case "permissions": UIApplication.shared.open(URL(string: UIApplication.openSettingsURLString)!)
    case "plan":
      guard let list = data["calls"] as? [[String: Any]], enabled else { return }
      UserDefaults.standard.set(data["silence"] as? [String: String], forKey: "quietHours")
      var items = plans.filter { $0.value <= now && now - $0.value < 75000 }
      for entry in list {
        if let key = entry["id"] as? String, let at = entry["at"] as? Double { items[key] = at }
      }
      plans = items
    case "state":
      if id == ended || (current != nil && id != call) { return }
      if data["active"] as? Bool == true {
        if current == nil {
          outgoing(id)
        } else if !answered, !answering, let uuid = current {
          answering = true
          request(CXAnswerCallAction(call: uuid))
        }
      } else if current == nil && enabled && voice.allowed && !quiet(now) {
        incoming(
          id, until: data["expires"] as? Double ?? now + 75000, valid: true, fromPush: false,
          finish: {})
      }
    case "bound":
      if call == id {
        bound = true
        answerWeb()
      }
    case "end": if call == id { end(.remoteEnded) }
    case "listen", "speak":
      guard current != nil else { return }
      queued[op] = data
      drain()
    case "cancelInput":
      if queued["listen"]?["id"] as? String == id { queued["listen"] = nil }
      voice.cancelInput(id)
    case "cancelOutput":
      if queued["speak"]?["id"] as? String == id { queued["speak"] = nil }
      voice.cancelOutput(id)
    default: break
    }
  }
  func drain() {
    guard audioReady && answered else { return }
    if let data = queued.removeValue(forKey: "speak"), let id = data["id"] as? String {
      voice.speak(id, data)
    }
    if let data = queued.removeValue(forKey: "listen"), let id = data["id"] as? String {
      if !voice.allowed && UIApplication.shared.applicationState == .active {
        queued["listen"] = data
        voice.permit {
          self.status()
          if !self.voice.allowed, self.queued.removeValue(forKey: "listen") != nil {
            self.emit("input", id, ["error": "not-allowed"])
          } else {
            self.drain()
          }
        }
      } else {
        voice.listen(id, data["lang"] as? String ?? "zh-CN")
      }
    }
  }
  func pushRegistry(
    _ registry: PKPushRegistry, didUpdate credentials: PKPushCredentials, for type: PKPushType
  ) {
    token = credentials.token.map { String(format: "%02x", $0) }.joined()
    status()
  }
  func pushRegistry(_ registry: PKPushRegistry, didInvalidatePushTokenFor type: PKPushType) {
    token = ""
    status()
  }
  var now: Double { Date().timeIntervalSince1970 * 1000 }
  func pushRegistry(
    _ registry: PKPushRegistry, didReceiveIncomingPushWith payload: PKPushPayload,
    for type: PKPushType, completion: @escaping () -> Void
  ) {
    let id = payload.dictionaryPayload["id"] as? String ?? ""
    let at = payload.dictionaryPayload["at"] as? Double ?? 0
    let valid =
      enabled && voice.allowed && abs((plans[id] ?? 0) - at) < 2000 && now >= at - 2000
      && now < at + 75000 && !quiet(at) && !quiet(now)
    incoming(id, until: at + 75000, valid: valid, fromPush: true, finish: completion)
  }
  func incoming(
    _ id: String, until: Double, valid: Bool, fromPush: Bool, finish: @escaping () -> Void
  ) {
    let uuid = UUID()
    let update = CXCallUpdate()
    update.remoteHandle = CXHandle(type: .generic, value: "Small iPhone")
    update.localizedCallerName = "Small iPhone"
    update.supportsDTMF = false
    update.supportsHolding = false
    update.supportsGrouping = false
    update.supportsUngrouping = false
    let take = valid && current == nil
    if take {
      current = uuid
      call = id
      bound = !fromPush
      systemRinging = true
      if fromPush {
        background = UIApplication.shared.beginBackgroundTask { [weak self] in self?.releaseTime() }
      }
    }
    provider.reportNewIncomingCall(with: uuid, update: update) { error in
      DispatchQueue.main.async {
        defer { finish() }
        guard error == nil else {
          if self.current == uuid { self.end(.failed) }
          return
        }
        guard take, self.current == uuid else {
          self.provider.reportCall(with: uuid, endedAt: Date(), reason: .unanswered)
          return
        }
        if fromPush && !self.bound { self.emit("invite", id) }
        if self.answered { return }
        self.expiry = Timer.scheduledTimer(
          withTimeInterval: max(0.1, (until - self.now) / 1000), repeats: false
        ) { _ in
          if self.current == uuid && !self.answered { self.end(.unanswered) }
        }
      }
    }
  }
  func request(_ action: CXCallAction) {
    controller.request(CXTransaction(action: action)) { error in
      if error != nil {
        DispatchQueue.main.async { if self.current == action.callUUID { self.end(.failed) } }
      }
    }
  }
  func outgoing(_ id: String) {
    let uuid = UUID()
    current = uuid
    call = id
    bound = true
    request(CXStartCallAction(call: uuid, handle: CXHandle(type: .generic, value: "Small iPhone")))
  }
  func configure(_ action: CXCallAction) -> Bool {
    guard action.callUUID == current else {
      action.fail()
      return false
    }
    do {
      try AVAudioSession.sharedInstance().setCategory(
        .playAndRecord, mode: .voiceChat, options: [.allowBluetoothHFP])
      expiry?.invalidate()
      answered = true
      action.fulfill()
      return true
    } catch {
      action.fail()
      end(.failed)
      return false
    }
  }
  func provider(_ provider: CXProvider, perform action: CXStartCallAction) {
    if configure(action) {
      provider.reportOutgoingCall(with: action.callUUID, startedConnectingAt: Date())
    }
  }
  func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
    if configure(action) {
      pending = true
      answerWeb()
      let uuid = action.callUUID
      DispatchQueue.main.asyncAfter(deadline: .now() + 25) { [weak self] in
        if let self, self.current == uuid && !self.bound { self.end(.failed) }
      }
    }
  }
  func answerWeb() {
    if bound && pending {
      pending = false
      emit("answer", call)
    }
  }
  func provider(_ provider: CXProvider, didActivate session: AVAudioSession) {
    audioReady = true
    if !systemRinging, let uuid = current {
      provider.reportOutgoingCall(with: uuid, connectedAt: Date())
    }
    drain()
  }
  func provider(_ provider: CXProvider, didDeactivate session: AVAudioSession) {
    audioReady = false
    voice.stop()
  }
  func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
    guard current == action.callUUID else {
      action.fail()
      return
    }
    emit("mute", call, ["muted": action.isMuted])
    action.fulfill()
  }
  func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
    guard current == action.callUUID else {
      action.fail()
      return
    }
    action.fulfill()
    end(nil)
  }
  func providerDidReset(_ provider: CXProvider) { end(nil) }
  func releaseTime() {
    if background != .invalid {
      UIApplication.shared.endBackgroundTask(background)
      background = .invalid
    }
  }
  func end(_ reason: CXCallEndedReason?) {
    guard let uuid = current else { return }
    if bound { emit(reason == .unanswered ? "miss" : "hang", call) }
    if let reason { provider.reportCall(with: uuid, endedAt: Date(), reason: reason) }
    ended = call
    plans[call] = nil
    current = nil
    call = ""
    bound = false
    answering = false
    pending = false
    answered = false
    audioReady = false
    systemRinging = false
    expiry?.invalidate()
    queued.removeAll()
    voice.stop()
    releaseTime()
  }
}

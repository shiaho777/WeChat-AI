import AVFoundation
import Speech

final class Voice: NSObject, AVSpeechSynthesizerDelegate, AVAudioPlayerDelegate {
  var event: (String, String, [String: Any]) -> Void = { _, _, _ in }
  private let synth = AVSpeechSynthesizer()
  private var player: AVAudioPlayer?
  private var utterance: AVSpeechUtterance?
  private var engine: AVAudioEngine?
  private var recognizer: SFSpeechRecognizer?
  private var job: SFSpeechRecognitionTask?
  private var request: SFSpeechAudioBufferRecognitionRequest?
  private var input = ""
  private var output = ""
  private var timer: Timer?
  private var partial = ""
  override init() {
    super.init()
    synth.delegate = self
    synth.usesApplicationAudioSession = true
  }
  var allowed: Bool {
    AVAudioSession.sharedInstance().recordPermission == .granted
      && SFSpeechRecognizer.authorizationStatus() == .authorized
  }
  func permit(_ done: @escaping () -> Void) {
    AVAudioSession.sharedInstance().requestRecordPermission { granted in
      guard granted else {
        DispatchQueue.main.async { done() }
        return
      }
      SFSpeechRecognizer.requestAuthorization { _ in DispatchQueue.main.async { done() } }
    }
  }
  func cancelInput(_ id: String) {
    guard id == input else { return }
    input = ""
    timer?.invalidate()
    engine?.stop()
    engine?.inputNode.removeTap(onBus: 0)
    engine = nil
    request?.endAudio()
    job?.cancel()
    job = nil
    recognizer = nil
    request = nil
    partial = ""
  }
  private func result(_ id: String, error: String? = nil) {
    guard id == input else { return }
    let text = partial
    cancelInput(id)
    if let error, text.isEmpty {
      event("input", id, ["error": error])
    } else {
      event("input", id, ["text": text, "final": true])
    }
  }
  func listen(_ id: String, _ lang: String) {
    cancelInput(input)
    input = id
    guard allowed else {
      result(id, error: "not-allowed")
      return
    }
    guard let speech = SFSpeechRecognizer(locale: Locale(identifier: lang)), speech.isAvailable
    else {
      result(id, error: "network")
      return
    }
    let audio = AVAudioEngine()
    let node = audio.inputNode
    let format = node.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else {
      result(id, error: "audio-capture")
      return
    }
    let req = SFSpeechAudioBufferRecognitionRequest()
    req.shouldReportPartialResults = true
    if speech.supportsOnDeviceRecognition { req.requiresOnDeviceRecognition = true }
    recognizer = speech
    request = req
    engine = audio
    node.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in req.append(buffer) }
    job = speech.recognitionTask(with: req) { [weak self] reply, error in
      DispatchQueue.main.async {
        guard let self, self.input == id else { return }
        if let reply {
          let text = reply.bestTranscription.formattedString
          if !text.isEmpty && self.partial != text {
            if self.partial.isEmpty { self.event("speech", id, [:]) }
            self.partial = text
            self.event("input", id, ["text": text, "final": false])
            self.timer?.invalidate()
            self.timer = Timer.scheduledTimer(withTimeInterval: 1.15, repeats: false) {
              [weak self] _ in self?.result(id)
            }
          }
          if reply.isFinal { self.result(id) }
        }
        if error != nil { self.result(id, error: "no-speech") }
      }
    }
    do {
      audio.prepare()
      try audio.start()
      timer = Timer.scheduledTimer(withTimeInterval: 45, repeats: false) { [weak self] _ in
        self?.result(id, error: "no-speech")
      }
    } catch { result(id, error: "audio-capture") }
  }
  func cancelOutput(_ id: String) {
    guard output == id else { return }
    output = ""
    utterance = nil
    player?.stop()
    player = nil
    synth.stopSpeaking(at: .immediate)
  }
  func speak(_ id: String, _ data: [String: Any]) {
    cancelOutput(output)
    output = id
    if let encoded = data["sound"] as? String, let bytes = Data(base64Encoded: encoded),
      let audio = try? AVAudioPlayer(data: bytes)
    {
      player = audio
      audio.delegate = self
      if audio.play() { return }
    }
    let phrase = AVSpeechUtterance(string: data["text"] as? String ?? "")
    phrase.voice = AVSpeechSynthesisVoice(language: data["lang"] as? String)
    utterance = phrase
    synth.speak(phrase)
  }
  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish phrase: AVSpeechUtterance) {
    if utterance === phrase {
      event("output", output, [:])
      utterance = nil
    }
  }
  func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
    if self.player === player {
      event("output", output, flag ? [:] : ["error": "audio"])
      self.player = nil
    }
  }
  func stop() {
    cancelInput(input)
    cancelOutput(output)
  }
}

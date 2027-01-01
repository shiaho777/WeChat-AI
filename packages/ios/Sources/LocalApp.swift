import Foundation
import Network
import UniformTypeIdentifiers

final class LocalApp {
  let origin = "http://127.0.0.1:49732"
  private let queue = DispatchQueue(label: "app.smalliphone.web")
  private var listener: NWListener?
  func start(_ result: @escaping (Bool) -> Void) {
    let params = NWParameters.tcp
    params.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: 49732)
    params.allowLocalEndpointReuse = true
    do {
      let server = try NWListener(using: params)
      listener = server
      server.stateUpdateHandler = { state in
        switch state {
        case .ready: DispatchQueue.main.async { result(true) }
        case .failed: DispatchQueue.main.async { result(false) }
        default: break
        }
      }
      server.newConnectionHandler = { [weak self] connection in
        guard let self else { return }
        connection.start(queue: queue)
        queue.asyncAfter(deadline: .now() + 15) { connection.cancel() }
        receive(connection, Data())
      }
      server.start(queue: queue)
    } catch { result(false) }
  }
  private func receive(_ connection: NWConnection, _ prior: Data) {
    connection.receive(minimumIncompleteLength: 1, maximumLength: 16384) {
      [weak self] chunk, _, ended, error in
      guard let self, let chunk, error == nil else {
        connection.cancel()
        return
      }
      let data = prior + chunk
      guard data.count <= 32768 else {
        connection.cancel()
        return
      }
      let text = String(decoding: data, as: UTF8.self)
      guard text.contains("\r\n\r\n") else {
        if ended { connection.cancel() } else { receive(connection, data) }
        return
      }
      let lines = text.components(separatedBy: "\r\n")
      let parts = lines[0].split(separator: " ")
      guard parts.count == 3, parts[0] == "GET" || parts[0] == "HEAD",
        lines.contains(where: { $0.lowercased() == "host: 127.0.0.1:49732" }),
        let root = Bundle.main.resourceURL?.appendingPathComponent("Web"),
        let path = String(parts[1].prefix { $0 != "?" }).removingPercentEncoding,
        !path.contains(".."), !path.contains("\0")
      else {
        connection.cancel()
        return
      }
      let file = root.appendingPathComponent(
        path == "/" || path.hasPrefix("/wechat") && !path.contains(".") ? "index.html" : path)
      guard let body = try? Data(contentsOf: file, options: .mappedIfSafe) else {
        connection.send(
          content: Data(
            "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".utf8),
          completion: .contentProcessed { _ in connection.cancel() })
        return
      }
      let mime =
        file.pathExtension == "js"
        ? "text/javascript"
        : UTType(filenameExtension: file.pathExtension)?.preferredMIMEType
          ?? "application/octet-stream"
      var slice = body.startIndex..<body.endIndex
      var status = "200 OK"
      var extra = ""
      if let header = lines.first(where: { $0.lowercased().hasPrefix("range: bytes=") }) {
        let range = header.dropFirst(13).split(separator: "-", omittingEmptySubsequences: false)
        if range.count == 2, let start = Int(range[0]), body.indices.contains(start) {
          let last = min(body.count - 1, Int(range[1]) ?? body.count - 1)
          if last >= start {
            slice = start..<(last + 1)
            status = "206 Partial Content"
            extra = "Content-Range: bytes \(start)-\(last)/\(body.count)\r\n"
          }
        }
      }
      let header =
        "HTTP/1.1 \(status)\r\nContent-Type: \(mime)\r\nCache-Control: no-store\r\nX-Frame-Options: DENY\r\nAccept-Ranges: bytes\r\n\(extra)Content-Length: \(slice.count)\r\nConnection: close\r\n\r\n"
      var output = Data(header.utf8)
      if parts[0] == "GET" { output.append(body[slice]) }
      connection.send(content: output, completion: .contentProcessed { _ in connection.cancel() })
    }
  }
}

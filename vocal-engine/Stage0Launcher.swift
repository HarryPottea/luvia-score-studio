import Foundation
import AppKit
// CI packaging probe only, not the release launcher.
if CommandLine.arguments.count == 2,
   CommandLine.arguments[1] == "--ci-package-probe",
   ProcessInfo.processInfo.environment["CI"] == "true",
   ProcessInfo.processInfo.environment["JWOO_STAGE0_PACKAGE_POC"] == "1",
   let profile = ProcessInfo.processInfo.environment["JWOO_ENGINE_DATA"],
   profile.hasPrefix("/") {
    let payload = Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/JwooPayload")
    let task = Process()
    task.executableURL = payload.appendingPathComponent("engine/JwooRender")
    task.arguments = ["list"]
    task.environment = ProcessInfo.processInfo.environment
    let pipe = Pipe()
    task.standardOutput = pipe
    do {
        try task.run()
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        task.waitUntilExit()
        guard task.terminationStatus == 0,
              let voices = try JSONSerialization.jsonObject(with: data) as? [Any],
              voices.isEmpty else { exit(2) }
        let node = Process()
        node.executableURL = payload.appendingPathComponent("runtime/node")
        node.arguments = ["--version"]
        try node.run()
        node.waitUntilExit()
        guard node.terminationStatus == 0 else { exit(3) }
        print("PASS_STAGE0_MAC_APP_NATIVE_DISCOVERY")
        exit(0)
    } catch { fputs("Package probe failed\n", stderr); exit(4) }
}
let app = NSApplication.shared
app.setActivationPolicy(.regular)
let alert = NSAlert()
alert.messageText = "J-WOO packaging prototype"
alert.informativeText = "Internal technical proof only. No installation or model download will be performed."
alert.addButton(withTitle: "Close")
app.activate(ignoringOtherApps: true)
alert.runModal()

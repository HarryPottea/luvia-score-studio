import Foundation
import AppKit
import ServiceManagement
let site=URL(string:"https://j-woo.production-cew.com/")!
func task(_ probe:Bool)->Process {
 let p=Process(),root=Bundle.main.bundleURL.appendingPathComponent("Contents/Resources/JwooPayload")
 p.executableURL=root.appendingPathComponent("runtime/node")
 p.arguments=[root.appendingPathComponent("vocal-engine/desktop-bootstrap.mjs").path]+(probe ? ["--ci-package-probe"] : [])
 p.currentDirectoryURL=root
 var env=ProcessInfo.processInfo.environment;env.removeValue(forKey:"NODE_OPTIONS");env.removeValue(forKey:"NODE_PATH");p.environment=env
 return p
}
if CommandLine.arguments.count>1{
 guard CommandLine.arguments.count==2,CommandLine.arguments[1]=="--ci-package-probe",ProcessInfo.processInfo.environment["CI"]=="true",ProcessInfo.processInfo.environment["JWOO_STAGE3_PACKAGE_TEST"]=="1" else {exit(2)}
 let p=task(true);p.standardOutput=FileHandle.nullDevice;p.standardError=FileHandle.nullDevice
 do{try p.run();p.waitUntilExit();exit(p.terminationStatus)}catch{exit(3)}
}
final class Launcher:NSObject,NSApplicationDelegate,NSWindowDelegate{
 var window:NSWindow!,child:Process?,input:Pipe?,buffer="",closing=false,ready=false
 let status=NSTextField(wrappingLabelWithString:"가창 엔진 시작 중…")
 let web=NSButton(title:"J-WOO 웹사이트 열기",target:nil,action:nil)
 let review=NSButton(title:"J-WOO 5.4 로컬 작업 공간 열기",target:nil,action:nil)
 let quit=NSButton(title:"엔진 종료",target:nil,action:nil)
 let login=NSButton(checkboxWithTitle:"Mac 로그인 시 자동 실행",target:nil,action:nil)
 func applicationDidFinishLaunching(_ notification:Notification){
  let existing=NSRunningApplication.runningApplications(withBundleIdentifier:"com.jwoo.vocal-engine.51").filter{$0.processIdentifier != ProcessInfo.processInfo.processIdentifier}
  if !existing.isEmpty{NSApplication.shared.terminate(nil);return}
  window=NSWindow(contentRect:NSRect(x:0,y:0,width:420,height:310),styleMask:[.titled,.closable,.miniaturizable],backing:.buffered,defer:false)
  window.title="J-WOO Vocal Engine 5.4";window.center();window.delegate=self
  let header=NSTextField(labelWithString:"J-WOO / VOCAL ENGINE");header.font=NSFont.boldSystemFont(ofSize:15)
  status.maximumNumberOfLines=3;web.target=self;web.action=#selector(openSite);web.isEnabled=false;review.target=self;review.action=#selector(openReview);review.isEnabled=false;quit.target=self;quit.action=#selector(stopApp)
  login.target=self;login.action=#selector(toggleLogin);if #available(macOS 13.0,*){login.state=SMAppService.mainApp.status == .enabled ? .on : .off}else{login.isEnabled=false}
  let stack=NSStackView(views:[header,status,review,web,login,quit]);stack.orientation = .vertical;stack.alignment = .leading;stack.spacing=15;stack.translatesAutoresizingMaskIntoConstraints=false
  let view=NSView();view.addSubview(stack);window.contentView=view
  NSLayoutConstraint.activate([stack.leadingAnchor.constraint(equalTo:view.leadingAnchor,constant:28),stack.trailingAnchor.constraint(equalTo:view.trailingAnchor,constant:-28),stack.topAnchor.constraint(equalTo:view.topAnchor,constant:26),status.widthAnchor.constraint(equalTo:stack.widthAnchor),web.widthAnchor.constraint(equalTo:stack.widthAnchor),review.widthAnchor.constraint(equalTo:stack.widthAnchor),quit.widthAnchor.constraint(equalTo:stack.widthAnchor)])
  window.makeKeyAndOrderFront(nil);NSApplication.shared.activate(ignoringOtherApps:true)
  let p=task(false),o=Pipe(),i=Pipe();child=p;input=i;p.standardInput=i;p.standardOutput=o;p.standardError=FileHandle.nullDevice
  o.fileHandleForReading.readabilityHandler={ [weak self] h in
   let data=h.availableData;if data.isEmpty{h.readabilityHandler=nil;return};let str=String(decoding:data,as:UTF8.self);DispatchQueue.main.async{self?.consume(str)}
  }
  p.terminationHandler={ [weak self] _ in DispatchQueue.main.async{
   guard let self=self else{return};self.web.isEnabled=false;self.review.isEnabled=false;self.quit.isEnabled=true
   if self.closing{NSApplication.shared.reply(toApplicationShouldTerminate:true)}else{self.status.stringValue=self.ready ? "엔진이 종료되었습니다. 앱을 다시 실행해 주세요." : "엔진 시작 실패 · 기존 엔진 또는 시스템 환경을 확인해 주세요."}
  }}
  do{try p.run()}catch{child=nil;status.stringValue="가창 엔진을 시작하지 못했습니다."}
 }
 func consume(_ chunk:String){
  buffer += chunk
  while let r=buffer.firstIndex(of:"\n"){
   let line=String(buffer[..<r]).trimmingCharacters(in:.whitespacesAndNewlines);buffer.removeSubrange(...r)
   switch line{
   case "JWOO_DESKTOP_READY":ready=true;web.isEnabled=true;review.isEnabled=FileManager.default.fileExists(atPath:Bundle.main.bundleURL.appendingPathComponent("Contents/Resources/JwooPayload/vocal-engine/review-site/index.html").path);status.stringValue="연결 준비 완료 · 웹사이트에서 연결을 승인하고 보컬을 선택하세요."
   case "JWOO_DESKTOP_BUSY":closing=false;quit.isEnabled=true;status.stringValue="설치 또는 가창 작업 중입니다. 완료하거나 취소한 후 종료해 주세요.";NSApplication.shared.reply(toApplicationShouldTerminate:false)
   case "JWOO_DESKTOP_ERROR":status.stringValue="엔진 시작 실패 · 기존 엔진이 실행 중인지 확인해 주세요."
   default:break
   }
  }
 }
 @objc func toggleLogin(){if #available(macOS 13.0,*){do{if login.state == .on{try SMAppService.mainApp.register()}else{try SMAppService.mainApp.unregister()}}catch{status.stringValue="로그인 항목 설정을 변경하지 못했습니다."};login.state=SMAppService.mainApp.status == .enabled ? .on : .off;if SMAppService.mainApp.status == .requiresApproval{status.stringValue="시스템 설정에서 로그인 항목을 승인해 주세요."}}}
 @objc func openReview(){NSWorkspace.shared.open(URL(string:"http://127.0.0.1:19474/")!)}
 @objc func openSite(){NSWorkspace.shared.open(site)}
 @objc func stopApp(){NSApplication.shared.terminate(nil)}
 func windowShouldClose(_ sender:NSWindow)->Bool{stopApp();return false}
 func applicationShouldTerminate(_ sender:NSApplication)->NSApplication.TerminateReply{
  guard let p=child,p.isRunning else{return .terminateNow}
  if closing{return .terminateLater};closing=true;quit.isEnabled=false;status.stringValue="엔진 종료 확인 중…"
  do{try input?.fileHandleForWriting.write(contentsOf:Data("STOP\n".utf8))}catch{closing=false;quit.isEnabled=true;status.stringValue="종료 요청 실패";return .terminateCancel}
  return .terminateLater
 }
}
let app=NSApplication.shared,delegate=Launcher();app.delegate=delegate;app.setActivationPolicy(.regular);app.run()

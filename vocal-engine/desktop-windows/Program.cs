using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;
using System.Threading;
using Microsoft.Win32;
static class Program {
 const string WebsiteUrl="https://j-woo.production-cew.com/";
 static ProcessStartInfo StartInfo(bool probe){
  var root=AppContext.BaseDirectory;var p=new ProcessStartInfo(Path.Combine(root,"runtime","node.exe")){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=root,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true};
  p.ArgumentList.Add(Path.Combine(root,"vocal-engine","desktop-bootstrap.mjs"));if(probe)p.ArgumentList.Add("--ci-package-probe");
  p.Environment.Remove("NODE_OPTIONS");p.Environment.Remove("NODE_PATH");return p;
 }
 [STAThread] static int Main(string[] args){
  if(args.Length!=0&&!(args.Length==1&&args[0]=="--login")){
   if(args.Length!=1||args[0]!="--ci-package-probe"||Environment.GetEnvironmentVariable("CI")!="true"||Environment.GetEnvironmentVariable("JWOO_STAGE3_PACKAGE_TEST")!="1")return 2;
   try{using var p=Process.Start(StartInfo(true))!;p.OutputDataReceived+=(_,_)=>{};p.ErrorDataReceived+=(_,_)=>{};p.BeginOutputReadLine();p.BeginErrorReadLine();if(!p.WaitForExit(Environment.GetEnvironmentVariable("JWOO_STAGE5_E2E")=="1"?2100000:180000)){p.Kill(true);return 3;}return p.ExitCode;}catch{return 4;}
  }
  using var mutex=new Mutex(true,@"Local\JwooVocalEngine51",out bool own);
  ApplicationConfiguration.Initialize();if(!own){MessageBox.Show("이미 J-WOO Vocal Engine이 실행 중입니다.","J-WOO");return 0;}
  Application.Run(new Launcher());return 0;
 }
 sealed class Launcher:Form{
  readonly Label status=new(){Text="가창 엔진 시작 중…",AutoSize=false,Width=360,Height=66};
  readonly Button web=new(){Text="J-WOO 웹사이트 열기",Enabled=false,Width=360,Height=42};
  readonly Button review=new(){Text="J-WOO 5.4 로컬 작업 공간 열기",Enabled=false,Width=360,Height=42};
  readonly Button quit=new(){Text="엔진 종료",Width=360,Height=36};
  readonly CheckBox login=new(){Text="Windows 로그인 시 자동 실행",AutoSize=true};
  const string RunKey=@"Software\Microsoft\Windows\CurrentVersion\Run",RunName="J-WOO Vocal Engine 5.1";
  string LoginCommand()=>"\""+Application.ExecutablePath+"\" --login";
  bool changingLogin;
  Process? child;bool closing=false,ready=false,allowClose=false;
  public Launcher(){
   Text="J-WOO Vocal Engine 5.4";ClientSize=new Size(420,335);StartPosition=FormStartPosition.CenterScreen;FormBorderStyle=FormBorderStyle.FixedDialog;MaximizeBox=false;BackColor=Color.FromArgb(247,246,240);
   var panel=new FlowLayoutPanel{Dock=DockStyle.Fill,FlowDirection=FlowDirection.TopDown,WrapContents=false,Padding=new Padding(24)};
   panel.Controls.Add(new Label{Text="J-WOO / VOCAL ENGINE",Font=new Font("Segoe UI",12,FontStyle.Bold),AutoSize=true});panel.Controls.Add(status);panel.Controls.Add(review);panel.Controls.Add(web);panel.Controls.Add(login);panel.Controls.Add(quit);Controls.Add(panel);
   try{using var k=Registry.CurrentUser.OpenSubKey(RunKey);var value=k?.GetValue(RunName) as string;login.Checked=value==LoginCommand();if(value!=null&&!login.Checked)login.Enabled=false;}catch{login.Enabled=false;}
   login.CheckedChanged+=(_,_)=>{if(changingLogin)return;try{using var k=Registry.CurrentUser.CreateSubKey(RunKey);var value=k.GetValue(RunName) as string;if(value!=null&&value!=LoginCommand())throw new Exception();if(login.Checked)k.SetValue(RunName,LoginCommand());else if(value==LoginCommand())k.DeleteValue(RunName,false);}catch{changingLogin=true;login.Checked=!login.Checked;changingLogin=false;MessageBox.Show("자동 실행 설정을 변경하지 못했습니다.","J-WOO");}};
   review.Click+=(_,_)=>{try{Process.Start(new ProcessStartInfo("http://127.0.0.1:19474/"){UseShellExecute=true});}catch{status.Text="로컬 작업 공간을 열 수 없습니다.";}};
   web.Click+=(_,_)=>{try{Process.Start(new ProcessStartInfo(Program.WebsiteUrl){UseShellExecute=true});}catch{status.Text="브라우저를 열 수 없습니다. J-WOO 웹사이트에 접속해 주세요.";}};
   quit.Click+=(_,_)=>Close();Shown+=(_,_)=>Launch();
   FormClosing+=(_,e)=>{if(allowClose||child==null||child.HasExited)return;e.Cancel=true;if(closing)return;closing=true;quit.Enabled=false;status.Text="엔진 종료 확인 중…";try{child.StandardInput.WriteLine("STOP");child.StandardInput.Flush();}catch{closing=false;quit.Enabled=true;status.Text="종료 요청 실패. 엔진 상태를 확인해 주세요.";}};
  }
  void Ui(Action a){if(IsDisposed||!IsHandleCreated)return;try{BeginInvoke(a);}catch(InvalidOperationException){}}
  void Launch(){
   try{
    child=new Process{StartInfo=StartInfo(false),EnableRaisingEvents=true};
    child.OutputDataReceived+=(_,e)=>{if(e.Data==null)return;Ui(()=>{
     if(e.Data=="JWOO_DESKTOP_READY"){ready=true;status.Text="연결 준비 완료 · 웹사이트에서 연결을 승인하고 보컬을 선택하세요.";web.Enabled=true;review.Enabled=File.Exists(Path.Combine(AppContext.BaseDirectory,"vocal-engine","review-site","index.html"));}
     else if(e.Data=="JWOO_DESKTOP_BUSY"){closing=false;quit.Enabled=true;status.Text="설치 또는 가창 작업 중입니다. 완료하거나 취소한 후 종료해 주세요.";}
     else if(e.Data=="JWOO_DESKTOP_ERROR"){status.Text="엔진 시작 실패 · 기존 엔진이 실행 중인지 확인해 주세요.";}
    });};
    child.ErrorDataReceived+=(_,_)=>{};
    child.Exited+=(_,_)=>Ui(()=>{web.Enabled=false;review.Enabled=false;quit.Enabled=true;allowClose=true;if(closing)Close();else status.Text=ready?"엔진이 종료되었습니다. 앱을 다시 실행해 주세요.":"엔진 시작 실패 · 기존 엔진 또는 시스템 환경을 확인해 주세요.";});
    if(!child.Start())throw new Exception();child.BeginOutputReadLine();child.BeginErrorReadLine();
   }catch{child=null;allowClose=true;status.Text="가창 엔진을 시작하지 못했습니다.";}
  }
 }
}

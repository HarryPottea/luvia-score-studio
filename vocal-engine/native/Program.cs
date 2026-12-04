using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using OpenUtau.Core;
using OpenUtau.Classic;
using OpenUtau.Core.DiffSinger;
using OpenUtau.Core.Format;
using OpenUtau.Core.Render;
using OpenUtau.Core.Ustx;
using OpenUtau.Core.Util;

// Standalone renderer using pinned official OpenUtau Core; no third-party HTTP API.
// Pump the main synchronization context while the native phonemizer/render workers run.
sealed class MainPump : SynchronizationContext {
    readonly BlockingCollection<(SendOrPostCallback, object?)> queue = new();
    public override void Post(SendOrPostCallback d, object? state) => queue.Add((d,state));
    public void Step() { if(queue.TryTake(out var item, 20)) item.Item1(item.Item2); }
}
// CI-only bounded upstream failure telemetry; no lyrics, paths, environment or keys.
sealed class Stage0DiagnosticSink : Serilog.Core.ILogEventSink {
    int count;
    public void Emit(Serilog.Events.LogEvent e) {
        if(e.Level < Serilog.Events.LogEventLevel.Warning || Interlocked.Increment(ref count)>40)return;
        var ex=e.Exception;
        var types=new List<string>();
        var methods=new List<string>();
        for(int i=0; ex!=null && i<5; i++,ex=ex.InnerException){
            types.Add(ex.GetType().FullName??"Unknown");
            var stack=new StackTrace(ex,false).GetFrames()??Array.Empty<StackFrame>();
            methods.AddRange(stack.Take(5).Select(f=>f.GetMethod()).Where(m=>m!=null).Select(m=>(m!.DeclaringType?.FullName??"")+"."+m.Name));
        }
        Console.Error.WriteLine("STAGE0_UPSTREAM "+JsonSerializer.Serialize(new{level=e.Level.ToString(),exceptionTypes=types,methods}));
    }
}
static class Program {
    const string ChiakiHash = "20bdc0c4a70580be3697013be54ad895c2e115cc8dea0e924d441d2fa97a8424";
    const string VocoderId = "pc_nsf_hifigan_44.1k_hop512_128bin_2025.02";
    const string VocoderHash = "ba7d43142d41f6900c8264b5662ca7125a50feb8760bb8b9615c61a8f5e6902e";
    static void InstallVocoder(string archive, string dependencies) {
        using(var stream=File.OpenRead(archive)) {
            if(stream.Length!=52760610 || !Convert.ToHexString(SHA256.HashData(stream)).Equals(VocoderHash,StringComparison.OrdinalIgnoreCase))
                throw new Exception("Official vocoder package digest mismatch.");
        }
        Directory.CreateDirectory(dependencies);
        var target=Path.Combine(dependencies,VocoderId);
        if(Directory.Exists(target)||File.Exists(target))throw new Exception("Existing vocoder dependency preserved.");
        var staging=Path.Combine(dependencies,".jwoo-vocoder-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(staging);
        try {
            using var zip=ZipFile.OpenRead(archive);
            if(zip.Entries.Count>100 || zip.Entries.Sum(e=>e.Length)>250L*1024*1024)throw new Exception("Vocoder package exceeds bounds.");
            var configs=zip.Entries.Where(e=>e.Name=="vocoder.yaml").ToArray();
            if(configs.Length!=1)throw new Exception("Expected exactly one vocoder config.");
            var prefix=configs[0].FullName[..^"vocoder.yaml".Length];
            var seen=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach(var entry in zip.Entries){
                var raw=entry.FullName;
                var name=raw.TrimEnd('/');
                if(name.Length==0||name.StartsWith('/')||name.Contains('\\')||name.Contains(':')||name.Split('/').Any(x=>x==""||x=="."||x==".."||x.EndsWith(" ")||x.EndsWith("."))||!seen.Add(name)||((entry.ExternalAttributes>>16)&0xF000)==0xA000)
                    throw new Exception("Unsafe vocoder package entry.");
                if(!raw.StartsWith(prefix,StringComparison.Ordinal)||string.IsNullOrEmpty(entry.Name))continue;
                var relative=raw[prefix.Length..];
                var ext=Path.GetExtension(relative).ToLowerInvariant();
                if(!new[]{".yaml",".yml",".onnx",".txt",".md",".json",".license",""}.Contains(ext))throw new Exception("Unsupported dependency file.");
                var output=Path.Combine(staging,relative.Replace('/',Path.DirectorySeparatorChar));
                Directory.CreateDirectory(Path.GetDirectoryName(output)!);
                using var source=entry.Open();
                using var dest=new FileStream(output,FileMode.CreateNew,FileAccess.Write);
                source.CopyTo(dest);
            }
            if(!File.Exists(Path.Combine(staging,"vocoder.yaml"))||!Directory.EnumerateFiles(staging,"*.onnx",SearchOption.AllDirectories).Any())throw new Exception("Incomplete vocoder package.");
            File.WriteAllText(Path.Combine(staging,"J-WOO-source.json"),JsonSerializer.Serialize(new{sha256=VocoderHash,credit="OpenVPI / DiffSinger Community",license="CC BY-NC-SA 4.0",terms="https://openvpi.github.io/vocoders/"}));
            Directory.Move(staging,target);
        } finally { if(Directory.Exists(staging))Directory.Delete(staging,true); }
    }
    // Only the reviewed official nested voice archive is copied; bundled plugin
    // DLLs, shortcuts and other pack members are never extracted or loaded.
    const string TigerPackHash = "b19d498f46f05f58f049ec2ec0ee2b569a01a4fbda41667922d7c773f1196c19";
    const string TigerVoiceHash = "2d02e8151da6f3367c27fcfb53a45ad2b3299c5dbfa66b7ea8240975f8f47afe";
    static void ExtractTigerVoice(string archive, string output) {
        if(!Path.IsPathFullyQualified(archive)||!Path.IsPathFullyQualified(output))throw new Exception("Absolute staging paths required.");
        using var input=File.OpenRead(archive);
        if(input.Length!=555302285L||!Convert.ToHexString(SHA256.HashData(input)).Equals(TigerPackHash,StringComparison.OrdinalIgnoreCase))throw new Exception("TIGER pack digest mismatch.");
        input.Position=0;
        using var zip=new ZipArchive(input,ZipArchiveMode.Read,true);
        var members=zip.Entries.Where(e=>e.FullName=="TIGER_DS_v106_PACK/Voice Library/TIGER_DS_v106.zip").ToArray();
        if(members.Length!=1||members[0].Length!=550048303L||((members[0].ExternalAttributes>>16)&0xF000)==0xA000)throw new Exception("TIGER voice component mismatch.");
        bool created=false;
        try {
            using(var source=members[0].Open())
            using(var dest=new FileStream(output,FileMode.CreateNew,FileAccess.Write)) {
                created=true; var buffer=new byte[1024*1024]; long size=0; int read;
                while((read=source.Read(buffer,0,buffer.Length))>0){
                    size=checked(size+read);if(size>550048303L)throw new Exception("TIGER component size limit.");
                    dest.Write(buffer,0,read);
                }
                if(size!=550048303L)throw new Exception("Incomplete TIGER component.");
            }
            using var verified=File.OpenRead(output);
            if(!Convert.ToHexString(SHA256.HashData(verified)).Equals(TigerVoiceHash,StringComparison.OrdinalIgnoreCase))throw new Exception("TIGER component digest mismatch.");
        } catch { if(created)File.Delete(output);throw; }
    }
    static int Main(string[] args) {
        try {
            if (args.Length < 1) throw new Exception("Specify list, install-chiaki or render.");
            var home = Environment.GetEnvironmentVariable("JWOO_ENGINE_DATA");
            if(string.IsNullOrWhiteSpace(home) || !Path.IsPathFullyQualified(home)) throw new Exception("Isolated engine data directory required.");
            Directory.CreateDirectory(home);
            Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
            var paths = PathManager.Inst;
            // Fail closed if the build did not apply our isolated data-path patch.
            if(Path.GetFullPath(paths.DataPath) != Path.GetFullPath(home)) throw new Exception("Unexpected OpenUtau data directory.");
            Directory.CreateDirectory(paths.SingersPath);
            Directory.CreateDirectory(paths.CachePath);
            if(args[0]=="ort-probe"&&args.Length==2){
                var version=Microsoft.ML.OnnxRuntime.OrtEnv.Instance().GetVersionString();
                using var options=new Microsoft.ML.OnnxRuntime.SessionOptions();
                if(version!=args[1])throw new Exception("Unexpected ONNX Runtime version.");
                Console.WriteLine("PASS_ORT_NATIVE_LOAD "+JsonSerializer.Serialize(new{version,architecture=System.Runtime.InteropServices.RuntimeInformation.ProcessArchitecture.ToString()}));
                return 0;
            }
            if(args[0]=="extract-tiger-voice"&&args.Length==3){ExtractTigerVoice(args[1],args[2]);return 0;}
            if(args[0]=="install-vocoder"&&args.Length==2){InstallVocoder(args[1],paths.DependencyPath);return 0;}
            if((args[0]=="install-chiaki" && args.Length==2)||(args[0]=="install-voice" && args.Length==3)) {
                var expected=args[0]=="install-chiaki"?ChiakiHash:args[2];
                if(expected.Length!=64||expected.Any(c=>!Uri.IsHexDigit(c)))throw new Exception("SHA256 required.");
                using(var s=File.OpenRead(args[1])) {
                    if(!Convert.ToHexString(SHA256.HashData(s)).Equals(expected,StringComparison.OrdinalIgnoreCase)) throw new Exception("Official archive checksum mismatch.");
                }
                // Never install into an existing voice directory. Archive bytes are pinned.
                if(args[0]=="install-chiaki" && Directory.EnumerateFileSystemEntries(paths.SingersPath).Any()) throw new Exception("Singer directory is not empty.");
                var target=Path.Combine(paths.SingersPath,"bank-"+expected.ToLowerInvariant());
                if(Directory.Exists(target)||File.Exists(target))throw new Exception("Voicebank already installed.");
                using(var zip=ZipFile.OpenRead(args[1])) {
                    long total=0; var names=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                    foreach(var entry in zip.Entries) {
                        var n=entry.FullName.Replace('\\','/').TrimEnd('/');
                        if(n.Length==0 || n.StartsWith('/') || n.Contains(':') || n.Split('/').Any(x=>x==".."||x=="."||x=="") || !names.Add(n) || ((entry.ExternalAttributes>>16)&0xF000)==0xA000) throw new Exception("Unsafe archive entry.");
                        if(n.Split('/').Any(x=>x.EndsWith(".")||x.EndsWith(" ")||System.Text.RegularExpressions.Regex.IsMatch(x,@"^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)",System.Text.RegularExpressions.RegexOptions.IgnoreCase))||System.Text.RegularExpressions.Regex.IsMatch(n,@"\.(exe|dll|dylib|so|bat|cmd|ps1|sh|app|js|py|vbs|msi|pkg|dmg)$",System.Text.RegularExpressions.RegexOptions.IgnoreCase))throw new Exception("Unsupported voicebank file.");
                        total=checked(total+entry.Length); if(total>4L*1024*1024*1024) throw new Exception("Voicebank exceeds extraction limit.");
                    }
                }
                try {
                    new VoicebankInstaller(target, (_,_)=>{}, Encoding.UTF8, Encoding.UTF8).Install(args[1],"diffsinger");
                } catch { if(Directory.Exists(target))Directory.Delete(target,true);throw; }
                return 0;
            }
            if(Environment.GetEnvironmentVariable("JWOO_STAGE0_DIAGNOSTICS")=="1") {
                Serilog.Log.Logger=new Serilog.LoggerConfiguration().MinimumLevel.Warning().WriteTo.Sink(new Stage0DiagnosticSink()).CreateLogger();
                TaskScheduler.UnobservedTaskException += (_,e)=>Console.Error.WriteLine("STAGE0_UNOBSERVED_TASK "+e.Exception.GetType().FullName);
            }
            var pump=new MainPump(); SynchronizationContext.SetSynchronizationContext(pump);
            var doc=DocManager.Inst; doc.PostOnUIThread = a=>pump.Post(_=>a(),null);
            // Construct the desktop playback singleton synchronously before any
            // worker can observe its constructor's early event subscription.
            // This CLI only writes files, so desktop transport commands are irrelevant.
            var playback=PlaybackManager.Inst;
            doc.RemoveSubscriber(playback);
            doc.Initialize(Thread.CurrentThread,TaskScheduler.FromCurrentSynchronizationContext());
            Preferences.Default.PreRender=false;
            // CPU is the compatibility baseline. No unsupported GPU promise.
            Preferences.Default.OnnxRunner="CPU";
            SingerManager.Inst.Initialize();
            if(args[0]=="list" && args.Length==1) {
                var singers = SingerManager.Inst.Singers.Values.Where(s=>s.SingerType==USingerType.DiffSinger && s.Found).Select(s=>new {id=s.Id,name=s.Name,singerType="DiffSinger",expressions=JwooExpressionCapabilities.Get(s)}).ToArray();
                Console.WriteLine(JsonSerializer.Serialize(singers));return 0;
            }
            if(args[0]!="render" || args.Length!=3) throw new Exception("Invalid command.");
            var project=Ustx.Load(args[1]);
            if(project.tracks.Count!=1 || project.parts.Count!=1 || project.parts[0] is not UVoicePart part) throw new Exception("Only one vocal track is allowed.");
            var track=project.tracks[0];
            if(track.Singer==null || track.Singer.SingerType!=USingerType.DiffSinger || !track.Singer.Found || (track.Phonemizer is not DiffSingerKoreanPhonemizer && track.Phonemizer is not DiffSingerKoreanG2PPhonemizer && track.Phonemizer.GetType()!=typeof(DiffSingerPhonemizer)) || track.RendererSettings.Renderer?.ToString()!="DIFFSINGER") throw new Exception("Real Korean DiffSinger renderer unavailable.");
            doc.ExecuteCmd(new LoadProjectNotification(project));
            project.ValidateFull();
            var watch=Stopwatch.StartNew();
            while(watch.Elapsed<TimeSpan.FromSeconds(120)) {
                pump.Step();
                if(part.PhonemesUpToDate && part.phonemes.Count>0 && part.renderPhrases.Count>0) break;
            }
            if(Environment.GetEnvironmentVariable("JWOO_STAGE0_DIAGNOSTICS")=="1")Console.Error.WriteLine("STAGE0_PHONEME_STATE "+JsonSerializer.Serialize(new{architecture=System.Runtime.InteropServices.RuntimeInformation.ProcessArchitecture.ToString(),elapsedMs=watch.ElapsedMilliseconds,upToDate=part.PhonemesUpToDate,phonemes=part.phonemes.Count,phrases=part.renderPhrases.Count,phonemeErrors=part.phonemes.Count(p=>p.Error),noteErrors=part.notes.Count(n=>n.Error),phonemizer=track.Phonemizer.GetType().FullName}));
            if(!part.PhonemesUpToDate || part.phonemes.Count==0 || part.renderPhrases.Count==0 || part.phonemes.Any(p=>p.Error) || part.notes.Any(n=>n.Error)) throw new Exception("Korean phoneme or phrase validation failed.");
            // A timing edit must have a real, exact native phoneme target.
            // Upstream clamps crossing phonemes; reject rather than silently claim an edit.
            foreach(var note in part.notes) {
                foreach(var o in note.phonemeOverrides) {
                    if(!o.offset.HasValue || o.offset.Value==0) continue;
                    var target=part.phonemes.Where(p=>p.Parent==note && p.index==o.index).ToArray();
                    if(target.Length!=1 || target[0].position-target[0].rawPosition!=o.offset.Value)
                        throw new Exception("Requested phoneme timing unavailable or overlaps another phoneme.");
                }
            }
            // Single dry vocal guide: render all native DiffSinger phrases directly.
            // Desktop RenderMixdown catches exceptions internally and can export a silent mix.
            // Preserve OpenUtau's phrase sample rate and exact position-minus-leading placement.
            RenderPhrase[] phrases;
            lock(part) { phrases=part.renderPhrases.ToArray(); }
            if(phrases.Length==0) throw new Exception("No phrases ready.");
            // CI-only deterministic numeric evidence from the actual native render phrases.
            if(Environment.GetEnvironmentVariable("JWOO_EXPRESSION_TEST")=="1"){
                var pitches=phrases.SelectMany(p=>p.pitches??Array.Empty<float>()).Where(float.IsFinite).OrderBy(x=>x).ToArray();
                var breath=phrases.SelectMany(p=>p.breathiness??Array.Empty<float>()).Where(float.IsFinite).ToArray();
                var tension=phrases.SelectMany(p=>p.tension??Array.Empty<float>()).Where(float.IsFinite).ToArray();
                if(pitches.Length==0)throw new Exception("Missing pitch evidence");
                var dyn=phrases.SelectMany(p=>p.dynamics??Array.Empty<float>()).Where(float.IsFinite).ToArray();
                var phones=part.phonemes.Select(p=>new{index=p.index,raw=p.rawPosition,position=p.position,phoneme=p.phoneme}).ToArray();
                Console.Error.WriteLine("EXPRESSION_EVIDENCE "+JsonSerializer.Serialize(new{median=pitches[pitches.Length/2],min=pitches[0],max=pitches[^1],breathMax=breath.Length==0?0:breath.Max(),powerMax=tension.Length==0?0:tension.Max(),dynamicsMin=dyn.Length==0?1:dyn.Min(),dynamicsMax=dyn.Length==0?1:dyn.Max(),phones}));
            }
            const int rate=44100, limit=610*rate;
            using var cancel=new CancellationTokenSource();
            var progress=new OpenUtau.Core.Render.Progress(phrases.Sum(p=>p.phones.Length));
            var segments=new List<(int start,float[] pcm)>();
            int end=0;
            foreach(var phrase in phrases) {
                var task=track.RendererSettings.Renderer.Render(phrase,progress,0,cancel,false);
                while(!task.IsCompleted && watch.Elapsed<TimeSpan.FromSeconds(540)) pump.Step();
                if(!task.IsCompleted){cancel.Cancel();throw new TimeoutException("Render exceeded limit.");}
                var result=task.GetAwaiter().GetResult();
                var pcm=result.samples;
                if(pcm==null||pcm.Length==0||pcm.Length>limit||pcm.Any(x=>!float.IsFinite(x))||!pcm.Any(x=>Math.Abs(x)>0.0001f))
                    throw new Exception("Native phrase returned invalid or silent PCM.");
                double offset=(result.positionMs-result.leadingMs)*rate/1000.0;
                if(!double.IsFinite(offset)||offset< -10*rate||offset>limit)throw new Exception("Invalid phrase placement.");
                int start=(int)Math.Round(offset,MidpointRounding.AwayFromZero);
                int stop=checked(start+pcm.Length);
                if(stop>limit||stop<=0)throw new Exception("Phrase outside render timeline.");
                segments.Add((start,pcm));end=Math.Max(end,stop);
            }
            if(end<=0||end>limit)throw new Exception("Invalid mix length.");
            var mix=new float[end];
            foreach(var segment in segments) {
                for(int i=Math.Max(0,-segment.start);i<segment.pcm.Length;i++)
                    mix[segment.start+i]+=segment.pcm[i];
            }
            if(mix.Any(x=>!float.IsFinite(x)))throw new Exception("Nonfinite mixed PCM.");
            if(!mix.Any(x=>Math.Abs(x)>0.0001f))throw new Exception("Silent mixed PCM.");
            float peak=mix.Max(x=>Math.Abs(x));
            if(peak>1f)for(int i=0;i<mix.Length;i++)mix[i]/=peak;
            Wave.WriteMono16Wav(args[2],mix);
            Console.Error.WriteLine($"RENDER_PHRASES={phrases.Length};PCM_FRAMES={mix.Length};RATE={rate}");
            if(!File.Exists(args[2]) || new FileInfo(args[2]).Length<44) throw new Exception("Render did not produce WAV.");
            return 0;
        } catch(Exception ex) { Console.Error.WriteLine(ex.GetType().Name+": "+ex.Message);
            // Method names only, not filesystem paths or scores.
            var frames=new StackTrace(ex,true).GetFrames()??Array.Empty<StackFrame>();
            foreach(var frame in frames.Take(12)) {
                var method=frame.GetMethod();
                if(method!=null)Console.Error.WriteLine("NATIVE_FRAME="+method.DeclaringType?.FullName+"."+method.Name);
            }
            return 1; }
    }
}

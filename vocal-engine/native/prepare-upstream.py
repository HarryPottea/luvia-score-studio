from pathlib import Path
import sys,re,os
root=Path(sys.argv[1])
p=root/"OpenUtau.Core/Util/PathManager.cs"
s=p.read_text(encoding="utf-8-sig")
needle="if (OS.IsMacOS()) {"
replacement="""if (!string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("JWOO_ENGINE_DATA"))) {
                DataPath = Path.GetFullPath(Environment.GetEnvironmentVariable("JWOO_ENGINE_DATA"));
                var cacheOverride = Environment.GetEnvironmentVariable("JWOO_ENGINE_CACHE");
                CachePath = string.IsNullOrWhiteSpace(cacheOverride) ? Path.Combine(DataPath, "Cache") : Path.GetFullPath(cacheOverride);
                HomePathIsAscii = true;
            } else if (OS.IsMacOS()) {"""
assert s.count(needle)==1
p.write_text(s.replace(needle,replacement),encoding="utf-8")
# Preserve the exact resource-manager names in upstream generated classes.
for project in ("OpenUtau.Core","OpenUtau.Plugin.Builtin"):
    folder=root/project
    p=folder/(project+".csproj")
    s=p.read_text(encoding="utf-8-sig")
    items=[]
    names=set()
    for resx in folder.rglob("*.resx"):
        designer=resx.with_suffix(".Designer.cs")
        if not designer.is_file(): raise RuntimeError(f"Missing designer for {resx}")
        m=re.search(r'ResourceManager\("([^"]+)"',designer.read_text(encoding="utf-8-sig"))
        if not m: raise RuntimeError(f"ResourceManager name missing for {resx}")
        name=m.group(1)+".resources"
        rel=resx.relative_to(folder).as_posix()
        if name in names: raise RuntimeError(f"Duplicate resource {name}")
        names.add(name)
        items.append(f'<EmbeddedResource Include="{rel}" ManifestResourceName="{name[:-10]}" LogicalName="{name}" WithCulture="false" />')
    assert items
    s=s.replace("</Project>","<PropertyGroup><EnableDefaultEmbeddedResourceItems>false</EnableDefaultEmbeddedResourceItems><EmbeddedResourceUseDependentUponConvention>false</EmbeddedResourceUseDependentUponConvention></PropertyGroup><ItemGroup>"+"".join(items)+"</ItemGroup></Project>")
    print(project, "explicit resources:", sorted(names))
    p.write_text(s,encoding="utf-8")

# A standalone renderer never initializes a hardware playback device. Upstream
# LoadProject notifications can still reach the subscribed playback manager.
p=root/"OpenUtau.Core/PlaybackManager.cs"
s=p.read_text(encoding="utf-8-sig")
needle="public void StopPlayback() {\n            AudioOutput.Stop();"
assert s.count(needle)==1
s=s.replace(needle,"public void StopPlayback() {\n            AudioOutput?.Stop();")
# Guard constructor-time metronome access as well, only in the vendored headless build.
start=s.index("public void StopPlayback() {")
end=s.index("public void PausePlayback()",start)
block=s[start:end]
assert block.count("metronomeEngine.Stop();")==1
s=s[:start]+block.replace("metronomeEngine.Stop();","metronomeEngine?.Stop();")+s[end:]
p.write_text(s,encoding="utf-8")

# Expose only configuration-derived capabilities through a narrow public bridge.
# DiffSingerSinger is internal in upstream; do not change its accessibility.
p=root/"OpenUtau.Core/DiffSinger/JwooExpressionCapabilities.cs"
assert not p.exists()
p.write_text("""using System;
using System.Collections.Generic;
using OpenUtau.Core.Ustx;
namespace OpenUtau.Core.DiffSinger {
    public static class JwooExpressionCapabilities {
        public static string[] Get(USinger singer) {
            if(singer is not DiffSingerSinger ds || ds.dsConfig==null || ds.Errors.Count>0)return Array.Empty<string>();
            var caps=new List<string>{"pitch","vibrato","dyn","phoneme-timing"};
            if(ds.HasPitchPredictor)caps.Add("pexp");
            if(ds.HasVariancePredictor && ds.dsConfig.useBreathinessEmbed)caps.Add("brec");
            if(ds.HasVariancePredictor && ds.dsConfig.useTensionEmbed)caps.Add("tenc");
            return caps.ToArray();
        }
    }
}
""",encoding="utf-8")

# Explicit Intel macOS CPU runtime build profile; never substitute libraries at runtime.
# ORT 1.24+ official Intel macOS artifacts were discontinued. 1.23.2 is
# a candidate, and native file presence, managed/native version, and real singing
# are independently enforced by CI. No WebGPU on this CPU-only profile.
if len(sys.argv)>2:
    if sys.argv[2] not in ("osx-x64","osx-arm64"):
        raise RuntimeError("Unknown macOS RID")
    if sys.argv[2]=="osx-x64":
        p=root/"OpenUtau.Core/OpenUtau.Core.csproj"
        s=p.read_text(encoding="utf-8-sig")
        old='<PackageReference Include="Microsoft.ML.OnnxRuntime" Version="1.31.0" />'
        plugin='<PackageReference Include="Microsoft.ML.OnnxRuntime.EP.WebGpu" Version="0.4.0" />'
        assert s.count(old)==1 and s.count(plugin)==1
        s=s.replace(old,'<PackageReference Include="Microsoft.ML.OnnxRuntime" Version="[1.23.2]" />').replace(plugin,'')
        p.write_text(s,encoding="utf-8")
        p=root/"OpenUtau.Core/Util/Onnx.cs"
        s=p.read_text(encoding="utf-8-sig")
        old='if (!OS.IsMacOS()) {'
        assert s.count(old)==1
        s=s.replace(old,'if (!OS.IsMacOS() || RuntimeInformation.ProcessArchitecture == Architecture.X64) {')
        p.write_text(s,encoding="utf-8")
        print("JWOO_INTEL_CPU_ORT_PIN=1.23.2")

# Stage 1 opt-in compact CPU-only profile. The renderer already fixes CPU
# preferences; do not register unused GPU providers or change the CPU version.
# This is a build candidate, not an in-place edit to installed runtimes.
if os.environ.get("JWOO_STAGE1_CPU_COMPACT")=="1":
    rid=sys.argv[2] if len(sys.argv)>2 else ("win-x64" if sys.platform=="win32" else "")
    if rid not in ("win-x64","osx-arm64","osx-x64"):
        raise RuntimeError("Unsupported compact CPU target")
    p=root/"OpenUtau.Core/OpenUtau.Core.csproj"
    s=p.read_text(encoding="utf-8-sig")
    if rid=="win-x64":
        old='<PackageReference Include="Microsoft.ML.OnnxRuntime.DirectML" Version="1.23.0" />'
        assert s.count(old)==1
        s=s.replace(old,'<PackageReference Include="Microsoft.ML.OnnxRuntime" Version="[1.23.0]" />')
    elif rid=="osx-arm64":
        old='<PackageReference Include="Microsoft.ML.OnnxRuntime.EP.WebGpu" Version="0.4.0" />'
        assert s.count(old)==1
        s=s.replace(old,'')
    # Intel already excludes WebGPU in the existing pinned compatibility patch.
    p.write_text(s,encoding="utf-8")
    p=root/"OpenUtau.Core/Util/Onnx.cs"
    s=p.read_text(encoding="utf-8-sig")
    start=s.index("        private static string getRunner() {")
    end=s.index("        /// <summary>",start)
    assert s[start:end].count('return runner;')==1
    s=s[:start]+'        private static string getRunner() { return "CPU"; }\n\n'+s[end:]
    p.write_text(s,encoding="utf-8")
    print("JWOO_STAGE1_CPU_ONLY_PROFILE="+rid)

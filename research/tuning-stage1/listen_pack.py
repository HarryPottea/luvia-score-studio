"""Offline, private A/B listening pack; no uploads, no AI render calls."""
import argparse, hashlib, html, json, pathlib, random, shutil, wave
import numpy as np
from benchmark import f0track, spectral, world_render, stretch_render

PAGE="""<!doctype html><html lang="ko"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; media-src 'self' file:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>J-WOO 5.4 | 로컬 청취 평가</title>
<style>
body{max-width:850px;margin:40px auto;padding:0 20px;font:16px system-ui,sans-serif;background:#f6f5ee;color:#243c32}
section{background:white;border:1px solid #c9d2c5;border-radius:12px;padding:20px;margin:18px 0}
audio{width:100%;margin:6px 0 14px}label{display:block;margin:10px 0}
select,textarea,button{font:inherit;padding:8px;border:1px solid #a8b5a6;border-radius:6px}
textarea{width:90%;min-height:60px}button{background:#244438;color:white;cursor:pointer;margin:6px}
small{color:#52665b}pre{white-space:pre-wrap}details{margin:18px 0}
</style><h1>J-WOO 5.4 / 청취 평가</h1>
<p>원본은 피치 목표가 다른 참고 음원입니다. A와 B는 같은 목표로 처리했으며 엔진 이름은 가렸습니다. 각 항목에서 한국어 발음과 자연스러움을 비교하세요. 시험 음량은 RMS를 맞췄습니다. 음원은 이 폴더에만 존재합니다.</p>
<p><small>5점: 자연스러움·발음 보존 우수 / 1점: 심한 음색 손상·발음 오류. 평가를 먼저 저장한 뒤 엔진을 공개하세요. 자동 재생이나 외부 전송 없음.</small></p>
%%SECTIONS%%
<button id="save">평가 JSON 저장</button><p id="status"></p>
<details id="reveal"><summary>평가 후 엔진 이름 공개</summary><pre>%%MAPPING%%</pre></details>
<script>
const audios=[...document.querySelectorAll('audio')];
audios.forEach(a=>a.addEventListener('play',()=>audios.forEach(b=>{if(b!==a)b.pause()})));
document.getElementById('save').onclick=()=>{
 const rows=[...document.querySelectorAll('section')].map(s=>({case:s.dataset.case,
  aNatural:s.querySelector('[name=aNatural]').value,aKorean:s.querySelector('[name=aKorean]').value,
  bNatural:s.querySelector('[name=bNatural]').value,bKorean:s.querySelector('[name=bKorean]').value,
  preferred:s.querySelector('[name=preferred]').value,notes:s.querySelector('textarea').value}));
 if(rows.some(r=>!r.aNatural||!r.aKorean||!r.bNatural||!r.bKorean||!r.preferred)){
  document.getElementById('status').textContent='모든 평가 항목을 선택하세요.';return;
 }
 const value={schema:'jwoo54-audition-v1',sourceSha256:'%%HASH%%',packId:'%%PACKID%%',revealedBeforeSave:revealed,rows};
 const blob=new Blob([JSON.stringify(value,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob);
 const a=document.createElement('a');a.href=url;a.download='jwoo54-audition.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 document.getElementById('status').textContent='JSON 다운로드를 요청했습니다. 저장 위치를 확인하세요.';
};
let revealed=false;document.getElementById('reveal').addEventListener('toggle',e=>{if(e.target.open)revealed=true});
</script></html>"""

def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def rms(x): return float(np.sqrt(np.mean(x*x)))
def write_pcm(p,x,sr):
    if not np.all(np.isfinite(x)) or np.max(abs(x))>0.981: raise ValueError("invalid audition PCM")
    with wave.open(str(p),"wb") as w:
        w.setnchannels(1);w.setsampwidth(2);w.setframerate(sr)
        w.writeframes(np.rint(x*32767).astype("<i2").tobytes())
def options():
    return '<option value="">선택</option>'+''.join('<option>'+str(n)+'</option>' for n in range(1,6))
def section(name,title):
    fields=''.join('<label>'+label+' <select name="'+key+'">'+options()+'</select></label>' for key,label in
       [('aNatural','A 자연스러움'),('aKorean','A 한국어 발음'),('bNatural','B 자연스러움'),('bKorean','B 한국어 발음')])
    return '<section data-case="'+name+'"><h2>'+title+'</h2>'+''.join('<label>'+label+'</label><audio controls preload="metadata" src="'+name+'-'+key+'.wav"></audio>' for key,label in [('ref','원본 참고'),('a','A'),('b','B')])+fields+'<label>선호 <select name="preferred"><option value="">선택</option><option>A</option><option>B</option><option value="tie">동등</option><option value="neither">둘 다 부적합</option></select></label><textarea placeholder="발음, 음색, 끊김 등 메모"></textarea></section>'

def main():
    p=argparse.ArgumentParser()
    for key in ("wav","exe","out"): p.add_argument("--"+key,required=True)
    a=p.parse_args(); src=pathlib.Path(a.wav).resolve(); out=pathlib.Path(a.out).resolve()
    exe=str(pathlib.Path(a.exe).resolve())
    if not pathlib.Path(exe).is_file(): raise ValueError("compiled Signalsmith executable required")
    if out.exists(): raise ValueError("output folder must not exist")
    digest=sha(src)
    with wave.open(str(src),"rb") as w:
        sr=w.getframerate()
        if w.getnchannels()!=1 or w.getsampwidth()!=2 or not 16000<=sr<=96000: raise ValueError("mono PCM16 WAV required")
        if not 2<=w.getnframes()/sr<=20: raise ValueError("select a 2–20 second solo vocal excerpt")
        x=np.frombuffer(w.readframes(w.getnframes()),dtype="<i2").astype(np.float64)/32768
    f,t=f0track(x,sr);sp,ap=spectral(x,sr,f,t)
    if np.count_nonzero(f)<len(f)*.15: raise ValueError("insufficient voiced audio")
    base=float(np.median(f[f>0])); sec=np.arange(len(x))/sr
    cases=[("pitch","중심 음정 +100 cents",np.full(len(x),100.),1.),
           ("mod","가변 피치 (5Hz, ±30 cents)",30*np.sin(2*np.pi*5*sec),1.),
           ("time","길이 20% 늘이기",np.zeros(len(x)),1.2)]
    out.mkdir(mode=0o700)
    mapping={}; sections=[]; entries=[]
    try:
        for name,title,c,ratio in cases:
            waves={"WORLD":world_render(x,sr,f,t,sp,ap,c,ratio,0),"Signalsmith":stretch_render(x,sr,c,ratio,0,base,exe)}
            for y in waves.values():
                if len(y)!=round(len(x)*ratio) or not np.all(np.isfinite(y)): raise ValueError("invalid result")
            order=list(waves);random.SystemRandom().shuffle(order);mapping[name]={"A":order[0],"B":order[1]}
            signals=[x,waves[order[0]],waves[order[1]]]
            if min(rms(y) for y in signals)<=1e-6: raise ValueError("silent result")
            # Equal RMS with common conservative target; do not clip or limit.
            target=min(rms(y)*min(1,.98/max(float(np.max(abs(y))),1e-9)) for y in signals)
            for key,y in zip(("ref","a","b"),signals):
                dest=out/(name+"-"+key+".wav")
                write_pcm(dest,y*target/rms(y),sr)
                entries.append({"file":dest.name,"sha256":sha(dest),"frames":len(y)})
            sections.append(section(name,title))
        packid=hashlib.sha256(json.dumps(entries,sort_keys=True).encode()).hexdigest()
        manifest={"schema":"jwoo54-listen-pack-v1","sourceSha256":digest,"packId":packid,"mapping":mapping,"files":entries,"sourceUnchanged":sha(src)==digest,"aiResynthesisCalls":0}
        if not manifest["sourceUnchanged"]: raise ValueError("source mutated")
        (out/"manifest.json").write_text(json.dumps(manifest,indent=2),encoding="utf8")
        (out/"listen.html").write_text(PAGE.replace("%%SECTIONS%%","".join(sections)).replace("%%MAPPING%%",html.escape(json.dumps(mapping,indent=2))).replace("%%HASH%%",digest).replace("%%PACKID%%",packid),encoding="utf8")
    except Exception:
        # Remove only this invocation's new output folder, never the source.
        shutil.rmtree(out);raise
    print("JWOO54_LISTEN_PACK "+json.dumps({"files":len(entries),"sourceUnchanged":True,"aiResynthesisCalls":0,"packId":packid,"humanAudition":"NOT_RUN"}))
if __name__=="__main__":main()

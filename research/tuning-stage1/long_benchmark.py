"""Independent research-only long-phrase processing and sampled peak RSS."""
import argparse, hashlib, json, pathlib, threading, time, wave
import numpy as np
import psutil
from benchmark import f0track, spectral, world_render, stretch_render, elapsed

def main():
    p=argparse.ArgumentParser()
    for key in ("wav","model","exe","out"): p.add_argument("--"+key,required=True)
    a=p.parse_args()
    source=pathlib.Path(a.wav); digest=hashlib.sha256(source.read_bytes()).hexdigest()
    proc=psutil.Process(); stop=threading.Event(); observations=[]
    def sample():
        while not stop.is_set():
            total=0
            for q in [proc]+proc.children(recursive=True):
                try: total+=q.memory_info().rss
                except (psutil.NoSuchProcess,psutil.AccessDenied): pass
            observations.append(total); stop.wait(.025)
    baseline=proc.memory_info().rss
    thread=threading.Thread(target=sample,daemon=True);thread.start()
    try:
        with wave.open(str(source),"rb") as w:
            sr=w.getframerate()
            assert w.getnchannels()==1 and w.getsampwidth()==2 and 16000<=sr<=96000
            x=np.frombuffer(w.readframes(w.getnframes()),dtype="<i2").astype(np.float64)/32768.
        assert 59<=len(x)/sr<=61
        (f,t),analysis=elapsed(lambda:f0track(x,sr))
        (sp,ap),spec=elapsed(lambda:spectral(x,sr,f,t))
        assert np.count_nonzero(f)>len(f)*.15
        base=float(np.median(f[f>0]))
        seconds=np.arange(len(x))/sr
        curve=25+30*np.sin(2*np.pi*5*seconds)
        rows=[]
        for engine,case,ratio,c in [("WORLD","variablePitch",1,curve),("Signalsmith","constantPitch",1,np.full(len(x),25.)),("Signalsmith","timeStretch",1.2,np.zeros(len(x)))]:
            fn=(lambda:world_render(x,sr,f,t,sp,ap,c,ratio,0)) if engine=="WORLD" else (lambda:stretch_render(x,sr,c,ratio,0,base,a.exe))
            y,ms=elapsed(fn)
            assert len(y)==round(len(x)*ratio) and np.all(np.isfinite(y))
            g,u=f0track(y,sr); ot=u/ratio
            original=np.interp(ot,t,f)
            expected=original*2**(np.interp(ot,seconds,c)/1200)
            # Stable voiced frames only: both neighbors at +/- 20 ms voiced.
            eligible=(original>0)&(np.interp(ot-.02,t,f)>0)&(np.interp(ot+.02,t,f)>0)
            valid=eligible&(g>0)
            assert np.count_nonzero(valid)>0
            err=abs(1200*np.log2(g[valid]/expected[valid]))
            row=dict(engine=engine,case=case,renderMs=ms,frames=len(y),medianAbsCents=float(np.median(err)),p95AbsCents=float(np.percentile(err,95)),coverage=float(np.count_nonzero(valid)/np.count_nonzero(eligible)),clipped=int(np.count_nonzero(abs(y)>1)),peak=float(np.max(abs(y))))
            row["objectiveGate"]=bool(row["medianAbsCents"]<=5 and row["coverage"]>=.9 and row["clipped"]==0)
            rows.append(row);del y,g,u
    finally:
        stop.set();thread.join()
    report=dict(model=a.model,seconds=len(x)/sr,sourceSha256=digest,sourceUnchanged=hashlib.sha256(source.read_bytes()).hexdigest()==digest,analysisMs=analysis,spectralAnalysisMs=spec,baselineRssBytes=baseline,sampledPeakCombinedRssBytes=max(observations),rssSamples=len(observations),samplePeriodMs=25,rows=rows,aiResynthesisCallsDuringTuning=0,humanAudition="NOT_RUN")
    pathlib.Path(a.out).write_text(json.dumps(report,indent=2,allow_nan=False),encoding="utf8")
    print("JWOO54_LONG_BENCHMARK "+json.dumps(report,allow_nan=False),flush=True)
    assert report["sourceUnchanged"] and len(observations)>1
if __name__=="__main__":main()

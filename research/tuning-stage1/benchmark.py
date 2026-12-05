"""Research-only comparative WAV processing. No network or AI engine calls."""
import argparse, hashlib, json, math, os, pathlib, platform, subprocess, tempfile, time, wave
import numpy as np
import pyworld as pw

def elapsed(fn):
    t=time.perf_counter(); value=fn(); return value,(time.perf_counter()-t)*1000

def f0track(x, sr):
    f,t=pw.dio(np.ascontiguousarray(x,dtype=np.float64),sr,f0_floor=65.,f0_ceil=800.,frame_period=5.)
    return pw.stonemask(x.astype(np.float64),f,t,sr),t

def spectral(x,sr,f,t):
    return pw.cheaptrick(x,f,t,sr),pw.d4c(x,f,t,sr)

def world_render(x,sr,f,t,sp,ap,curve,ratio,formant):
    if ratio==1 and formant==0 and not np.any(curve): return x.copy()
    shift=np.interp(t,np.arange(len(x))/sr,curve)
    target=f*2**(shift/1200.)
    if formant:
        bins=np.arange(sp.shape[1]); src=bins/2**(formant/12.)
        sp=np.stack([np.interp(src,bins,row) for row in sp])
    n=round(len(x)*ratio); grid=np.minimum(np.arange(round((len(f)-1)*ratio)+1)/ratio,len(f)-1)
    if ratio!=1:
        lo=np.floor(grid).astype(int); hi=np.minimum(lo+1,len(f)-1); u=grid-lo
        nearest=np.rint(grid).astype(int)
        target=np.where((target[lo]>0)&(target[hi]>0),target[lo]*(1-u)+target[hi]*u,target[nearest])
        sp=sp[lo]*(1-u[:,None])+sp[hi]*u[:,None]
        ap=ap[lo]*(1-u[:,None])+ap[hi]*u[:,None]
    y=pw.synthesize(np.ascontiguousarray(target),np.ascontiguousarray(sp),np.ascontiguousarray(ap),sr,5.)
    y=np.pad(y,(0,max(0,n-len(y))))[:n]
    # Preserve original unvoiced/silent samples for equal-duration pitch edits;
    # 10 ms smoothing avoids hard cuts. Time edits need separate boundary work.
    if ratio==1:
        voiced=np.interp(np.arange(n)/sr,t,(f>0).astype(float))
        width=max(1,round(sr*.01)); weights=np.ones(width)/width
        mask=np.convolve(voiced,weights,mode="same")
        y=y*mask+x*(1-mask)
    return y

def stretch_render(x,sr,curve,ratio,formant,base,exe):
    if ratio==1 and formant==0 and not np.any(curve): return x.copy()
    with tempfile.TemporaryDirectory(prefix="jwoo-stretch-") as d:
        p=pathlib.Path(d); a,b,c=(p/s for s in ("in.f32","curve.f32","out.f32"))
        x.astype("<f4").tofile(a); curve.astype("<f4").tofile(b)
        subprocess.run([exe,str(a),str(b),str(c),str(sr),str(ratio),str(formant),str(base)],check=True,capture_output=True,timeout=120)
        return np.fromfile(c,dtype="<f4").astype(np.float64)

def acf_pitch(x,sr,expected):
    """Independent autocorrelation check near known fixture pitch, with parabolic refinement."""
    z=x-np.mean(x); z=z*np.hanning(len(z)); size=1<<(2*len(z)-1).bit_length()
    ac=np.fft.irfft(abs(np.fft.rfft(z,size))**2,size)
    lo=max(2,int(sr/(expected*1.15))); hi=min(len(z)-2,int(sr/(expected*.85))+1)
    k=lo+int(np.argmax(ac[lo:hi+1]))
    a,b,c=ac[k-1:k+2]; delta=.5*(a-c)/(a-2*b+c) if abs(a-2*b+c)>1e-20 else 0
    return sr/(k+np.clip(delta,-.5,.5))

def evaluate(x,y,sr,f,t,curve,ratio,notes,formant):
    expected_n=round(len(x)*ratio)
    if len(y)!=expected_n or not np.all(np.isfinite(y)): raise ValueError("invalid output")
    g,u=f0track(y,sr)
    orig_t=u/ratio; orig_f=np.interp(orig_t,t,f)
    expected=orig_f*2**(np.interp(orig_t,np.arange(len(x))/sr,curve)/1200)
    stable=np.zeros(len(u),dtype=bool)
    for start,end,_ in notes: stable|=(orig_t>=start+.25)&(orig_t<=end-.25)
    eligible=stable&(orig_f>0); valid=eligible&(g>0)
    if not np.any(valid): raise ValueError("no matched voiced frames")
    err=1200*np.log2(g[valid]/expected[valid])
    ac_errors=[]
    for start,end,midi in notes:
        sec=(start+end)/2
        for dt in [-.16,0,.16]:
            sec0=sec+dt; h=round(sr*.04)
            a=round(sec0*sr); b=round(sec0*ratio*sr)
            if min(a,b)<h or a+h>len(x) or b+h>len(y): continue
            ex=440*2**((midi-69)/12)
            p=acf_pitch(x[a-h:a+h],sr,ex)
            target=p*2**(curve[a]/1200)
            q=acf_pitch(y[b-h:b+h],sr,target)
            ac_errors.append(abs(1200*math.log2(q/target)))
    # Spectral envelope deviation on matched voiced frames (proxy only, not perceptual quality).
    idx=np.flatnonzero(valid)[::max(1,int(np.count_nonzero(valid)/80))]
    if len(idx)==0: raise ValueError("no spectral samples")
    sy=pw.cheaptrick(y,g,u,sr)[idx]
    sx=pw.cheaptrick(x,f,t,sr)[np.clip(np.rint(orig_t[idx]/.005).astype(int),0,len(f)-1)]
    hz=np.linspace(0,sr/2,sx.shape[1]); bins=np.flatnonzero((hz>=300)&(hz<=4000))
    def db(s):
        a=10*np.log10(np.maximum(s[:,bins],1e-12)); return a-a.mean(axis=1,keepdims=True)
    env_rmse=float(np.sqrt(np.mean((db(sy)-db(sx))**2)))
    peak=float(np.max(abs(y))); rms=float(np.sqrt(np.mean(y*y)))
    return dict(frames=len(y),medianAbsCents=float(np.median(abs(err))),p95AbsCents=float(np.percentile(abs(err),95)),
        signedMedianCents=float(np.median(err)),independentMedianAbsCents=float(np.median(ac_errors)),
        voicedCoverage=float(np.count_nonzero(valid)/np.count_nonzero(eligible)),spectralEnvelopeRmseDb=env_rmse,
        peak=peak,rms=rms,clipped=int(np.count_nonzero(abs(y)>1.0)),formantSemitones=formant)

def main():
    p=argparse.ArgumentParser();p.add_argument("--wav",required=True);p.add_argument("--notes",required=True);p.add_argument("--model",required=True);p.add_argument("--exe",required=True);p.add_argument("--out",required=True);a=p.parse_args()
    path=pathlib.Path(a.wav); digest=hashlib.sha256(path.read_bytes()).hexdigest()
    with wave.open(str(path),"rb") as w:
        sr=w.getframerate()
        if w.getnchannels()!=1 or w.getsampwidth()!=2 or not 16000<=sr<=96000: raise ValueError("mono PCM16 required")
        x=np.frombuffer(w.readframes(w.getnframes()),dtype="<i2").astype(np.float64)/32768.
    notes=json.loads(a.notes)
    if not 9<=len(x)/sr<=15 or len(notes)<4: raise ValueError("expected multi-note 10 second render")
    (f,t),analyze=elapsed(lambda:f0track(x,sr))
    (sp,ap),spectrum=elapsed(lambda:spectral(x,sr,f,t))
    if np.count_nonzero(f)>len(f)*.15: base=float(np.median(f[f>0]))
    else: raise ValueError("insufficient voicing")
    st=np.arange(len(x))/sr
    modulation=np.zeros_like(st); drift=np.zeros_like(st)
    for start,end,_ in notes:
        mask=(st>=start)&(st<end); frac=(st[mask]-start)/(end-start)
        modulation[mask]=30*np.sin(2*np.pi*5*(st[mask]-start))
        drift[mask]=80*(frac-.5)
    # Control values are explicit pitch corrections. They are not yet measured
    # modulation/drift removal; that requires the stage-2 note analysis.
    cases=[("identity",np.zeros_like(st),1,0),("plus25",np.full_like(st,25),1,0),
           ("plus100",np.full_like(st,100),1,0),("minus100",np.full_like(st,-100),1,0),
           ("modulation",modulation,1,0),("drift",drift,1,0),
           ("formant",np.zeros_like(st),1,2),("stretch",np.zeros_like(st),1.2,0)]
    report={"model":a.model,"platform":platform.system(),"arch":platform.machine(),"inputSha256":digest,
            "sampleRate":sr,"inputFrames":len(x),"seconds":len(x)/sr,"analysisMs":analyze,"spectralAnalysisMs":spectrum,
            "versions":{"numpy":np.__version__,"pyworld":pw.__version__},"cases":[],
            "humanAudition":"NOT_RUN","aiResynthesisCallsDuringTuning":0,"sourceUnchanged":False}
    for name,curve,ratio,formant in cases:
        for engine in ("WORLD","Signalsmith"):
            try:
                fn=(lambda:world_render(x,sr,f,t,sp,ap,curve,ratio,formant)) if engine=="WORLD" else (lambda:stretch_render(x,sr,curve,ratio,formant,base,a.exe))
                y,ms=elapsed(fn)
                if name=="identity":
                    assert np.array_equal(y,x)
                    m={"identityPcmExact":True,"frames":len(y)}
                else: m=evaluate(x,y,sr,f,t,curve,ratio,notes,formant)
                report["cases"].append(dict(case=name,engine=engine,renderMs=ms,**m))
            except Exception as e:
                report["cases"].append(dict(case=name,engine=engine,error=type(e).__name__+": "+str(e)[:300]))
    # A 180-second repeated real-voice fixture measures blockwise analysis,
    # not a new 3-minute song. Keep buffers bounded; record the seams separately.
    repeated=math.ceil(180/(len(x)/sr))
    _,long_ms=elapsed(lambda:[f0track(x[:min(len(x),round((180-i*len(x)/sr)*sr))],sr)[0].size for i in range(repeated) if 180-i*len(x)/sr>.05])
    report["repeated180sBlockAnalysisMs"]=long_ms
    start,end,_=notes[1]; lo=round(start*sr); hi=round(end*sr); clip=x[lo:hi].copy()
    (cf,ct),clip_analysis=elapsed(lambda:f0track(clip,sr))
    (cs,ca),clip_spec=elapsed(lambda:spectral(clip,sr,cf,ct))
    cc=np.full(len(clip),25.)
    report["singleNoteAnalysisMs"]=clip_analysis+clip_spec
    for engine in ("WORLD","Signalsmith"):
        fn=(lambda:world_render(clip,sr,cf,ct,cs,ca,cc,1,0)) if engine=="WORLD" else (lambda:stretch_render(clip,sr,cc,1,0,base,a.exe))
        try:
            samples=[]
            for _ in range(3):
                y,ms=elapsed(fn)
                if len(y)!=len(clip) or not np.all(np.isfinite(y)): raise ValueError("single note invalid")
                samples.append(ms)
            report[engine+"SingleNoteOfflineMs"]={"median":float(np.median(samples)),"max":max(samples),"samples":samples}
        except Exception as e:
            report[engine+"SingleNoteOfflineError"]=str(e)[:300]
    report["sourceUnchanged"]=hashlib.sha256(path.read_bytes()).hexdigest()==digest
    # Compare objective gates; never promote a quality proxy to listening PASS.
    for engine in ("WORLD","Signalsmith"):
        rows=[r for r in report["cases"] if r["engine"]==engine]
        basic=all("error" not in r for r in rows)
        pitch=[r for r in rows if r["case"] in ("plus25","plus100","minus100")]
        ok=basic and report["sourceUnchanged"] and all(r["medianAbsCents"]<=5 and r["voicedCoverage"]>=.9 and r["clipped"]==0 for r in pitch)
        report[engine+"ObjectiveConstantPitchGate"]=bool(ok)
    pathlib.Path(a.out).write_text(json.dumps(report,indent=2,allow_nan=False),encoding="utf8")
    print("JWOO54_TUNING_BENCHMARK "+json.dumps(report,allow_nan=False),flush=True)
    if not report["sourceUnchanged"] or not all(any(r["engine"]==e and "error" not in r and r["case"]=="plus100" for r in report["cases"]) for e in ("WORLD","Signalsmith")):
        raise SystemExit("benchmark incomplete")
if __name__=="__main__": main()

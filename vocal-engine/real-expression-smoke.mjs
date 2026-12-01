// CI only: verify real native expression sampling and rendered audio.
import {writeFile,readFile} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {applyNoteEdits,buildUstx,STYLES,validatePlan,secondsAt} from '../src/vocal-core.js';
import {validateRenderedWav} from './wav-gate.mjs';
export async function verifyActualExpression({renderer,work,opts,run,model,host,headers}){
 const caps=model.expressions;
 if(!caps?.includes('pitch')||!caps?.includes('vibrato')||model.noteEditVersion!==1)throw Error('Native model capability discovery incomplete: '+JSON.stringify(caps));
 const tone=model.gender==='남성'?48:60;
 const base=validatePlan({duration:2880,tempos:[{position:0,bpm:120}],notes:[{position:480,duration:1920,tone,lyric:'아'}]});
 const edit={lyric:'나',pitch:[{at:0,cents:100,shape:'l'},{at:50,cents:100,shape:'io'},{at:100,cents:100,shape:'l'}],vibrato:{length:65,period:180,depth:40,in:10,out:10}};
 if(caps.includes('brec'))edit.breath=45;
 if(caps.includes('tenc'))edit.power=50;
 if(caps.includes('pexp'))edit.expression=70;
 const changed=applyNoteEdits(base,[{index:0,edit}],model);
 const results=[];
 for(const [name,plan] of [['base',base],['edited',changed]]){
  const input=path.join(work,'expr-'+name+'.ustx'),output=path.join(work,'expr-'+name+'.wav');
  await writeFile(input,buildUstx(plan,model,STYLES.neutral),{flag:'wx',mode:0o600});
  const r=await run(renderer,['render',input,output],{...opts,timeout:550000,env:{...opts.env,JWOO_ENGINE_CACHE:path.join(work,'expr-cache-'+name),JWOO_EXPRESSION_TEST:'1'}});
  const line=r.stderr.split(/\r?\n/).find(s=>s.startsWith('EXPRESSION_EVIDENCE '));
  if(!line)throw Error('Native expression evidence missing');
  const evidence=JSON.parse(line.slice('EXPRESSION_EVIDENCE '.length));
  const bytes=validateRenderedWav(await readFile(output),secondsAt(plan,2400),secondsAt(plan,2880));
  results.push({evidence,sha256:createHash('sha256').update(bytes).digest('hex')});
 }
 const [a,b]=results,delta=b.evidence.median-a.evidence.median;
 if(delta<50||delta>150||b.evidence.max-b.evidence.min<20||a.sha256===b.sha256)throw Error('Native pitch/vibrato evidence mismatch '+JSON.stringify({a,b,delta}));
 if(caps.includes('brec')&&b.evidence.breathMax<40)throw Error('Native breath curve missing '+JSON.stringify(b));
 if(caps.includes('tenc')&&b.evidence.powerMax<45)throw Error('Native tension curve missing '+JSON.stringify(b));
 const response=await fetch(host+'/render',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({plan:changed,modelId:model.id,style:STYLES.neutral}),signal:AbortSignal.timeout(600000)});
 if(!response.ok)throw Error('Edited HTTP render failed: '+response.status);
 const bytes=validateRenderedWav(new Uint8Array(await response.arrayBuffer()),secondsAt(changed,2400),secondsAt(changed,2880));
 console.log(JSON.stringify({status:'PASS_STAGE4_REAL_NOTE_EXPRESSION',model:model.label,caps,baseline:a,edited:b,pitchMedianDeltaCents:delta,bridgeBytes:bytes.length,audition:'NOT_VERIFIED',pronunciation:'TEXT_OVERRIDE_NATIVE_RENDER_ONLY'}));
}

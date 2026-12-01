import {alignedVocal,mixPreview} from './vocal-workflow.js';
self.onmessage=({data})=>{try{const result=data.kind==='aligned'?alignedVocal(...data.args):data.kind==='mix'?mixPreview(...data.args):(()=>{throw Error('Invalid audio operation')})();self.postMessage({ok:true,result},[result.wav.buffer]);}catch(error){self.postMessage({ok:false,error:error.message||'Audio processing failed'});}};

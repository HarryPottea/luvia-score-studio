import {ensembleAudio} from './vocal-ensemble-core.js';
self.onmessage=({data})=>{try{const result=ensembleAudio(data.rows,data.options);const transfers=[result.mix.buffer,...result.stems.map(s=>s.wav.buffer)];if(result.midi)transfers.push(result.midi.buffer);self.postMessage({ok:true,result},transfers);}catch(e){self.postMessage({ok:false,error:e.message||'앙상블 오디오 처리 실패'});}};

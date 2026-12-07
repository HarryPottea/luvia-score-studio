import test from 'node:test';
import assert from 'node:assert/strict';
import {suggestKoreanPronunciation} from '../src/vocal-korean-pronunciation.js';
const notes=s=>Array.from(s,(lyric,i)=>({position:i*480,duration:480,tone:60,lyric}));
const apply=(n,c)=>n.map((v,i)=>c.find(x=>x.index===i)?.lyric??v.lyric).join('');
for(const [a,b] of [['꽃이','꼬치'],['같이','가치'],['길을','기를'],['옷이','오시'],['국물','궁물'],['먹는','멍는'],['입는','임는'],['먹고','먹꼬'],['학교','학꾜'],['사랑','사랑']]){
 test(a+' review candidate',()=>{const n=notes(a),before=JSON.stringify(n),c=suggestKoreanPronunciation(n);assert.equal(apply(n,c),b);assert.equal(JSON.stringify(n),before);});
}
test('rests, melisma, manual override and protected notes do not trigger liaison',()=>{
 const n=notes('꽃이');n[1].position+=480;assert.deepEqual(suggestKoreanPronunciation(n),[]);
 const m=notes('꽃+이');assert.deepEqual(suggestKoreanPronunciation(m),[]);
 const k=notes('꽃이');k[0].edit={lyric:'꼬'};assert.deepEqual(suggestKoreanPronunciation(k),[]);
 assert.deepEqual(suggestKoreanPronunciation(notes('꽃이'),{protectedIndices:[1]}),[]);
});
test('uncertain multi-syllable and complex coda inputs remain unchanged',()=>{
 assert.deepEqual(suggestKoreanPronunciation([{position:0,duration:480,lyric:'꽃잎'},{position:480,duration:480,lyric:'이'}]),[]);
 assert.deepEqual(suggestKoreanPronunciation(notes('읽어')),[]);
});

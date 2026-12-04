// Immutable build-time catalog. No caller-supplied URLs or hashes.
// Release enablement is separate from technical compatibility.
export const VOICE_CATALOG=Object.freeze([
 Object.freeze({id:'chiaki-v1.7',family:'chiaki',version:'1.7',releaseOrder:17,label:'Chiaki v1.7',gender:'여성',credit:'Vocal: Chiaki',termsUrl:'https://chiaki.ch/en/character/chiaki',termsRevision:'chiaki-v1.7-2026-12-03',availability:'available',namePattern:/chiaki/i,phonemizer:'korean-legacy',tone:60,assets:Object.freeze([
 Object.freeze({kind:'voice',url:'https://huggingface.co/chiakic/chiaki-diffsinger/resolve/5b161e662396ff9d2a770d01e97e762169975f1b/Chiaki.zip',bytes:451343533,sha256:'c948c1faad088fad358a7227018a7d096d530cbf86840b53eb606278f9eb8cd9',hosts:Object.freeze(['huggingface.co','.huggingface.co','.hf.co'])})])}),
 Object.freeze({id:'aegaeon',family:'aegaeon',version:'UTAU PLUS',label:'AEGAEON (UTAU PLUS)',gender:'남성',credit:'Vocal: AEGAEON',termsUrl:'https://mage-p.weebly.com/aegaeon.html',termsRevision:'pending-authorized-source',availability:'awaiting-source-authorization',assets:Object.freeze([])})
]);

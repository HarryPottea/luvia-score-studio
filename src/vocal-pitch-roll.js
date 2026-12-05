// Pitch control points are relative to each note's nominal pitch and duration.
// These are editing inputs, not measured synthesized F0.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export const neutralPitch=()=>[{at:0,cents:0,shape:'io'},{at:100,cents:0,shape:'io'}];
const finite=x=>{if(!Number.isFinite(x))throw Error('피치 위치 오류');return x;};
export function pitchPoint(at,cents,shape='l'){return {at:Math.round(clamp(finite(at),0,100)),cents:Math.round(clamp(finite(cents),-200,200)),shape};}
export function movePitchPoint(points,i,at,cents){
 if(!Number.isInteger(i)||!points[i])throw Error('피치 점 선택 오류');
 const out=points.map(p=>({...p})),p=out[i];p.cents=pitchPoint(at,cents).cents;
 if(i>0&&i<out.length-1){const lo=Math.ceil(out[i-1].at+1),hi=Math.floor(out[i+1].at-1);if(lo<=hi)p.at=clamp(Math.round(finite(at)),lo,hi);}
 return out;
}
export function insertPitchPoint(points,at,cents){
 const p=pitchPoint(at,cents,'io');if(points.length>=16||p.at===0||p.at===100||points.some(x=>Math.abs(x.at-p.at)<1))throw Error('피치 점은 음표 내부에 최대 16개까지 지정할 수 있습니다.');
 return [...points.map(x=>({...x})),p].sort((a,b)=>a.at-b.at);
}
export function removePitchPoint(points,i){
 if(!Number.isInteger(i)||i<=0||i>=points.length-1)throw Error('시작점과 끝점은 삭제할 수 없습니다.');
 return points.filter((_,j)=>i!==j).map(p=>({...p}));
}
// A pen stroke replaces one note's curve, extends its first/last values to
// the note boundaries, and retains at most 14 evenly sampled interior points.
export function drawPitchStroke(samples){
 if(!Array.isArray(samples)||!samples.length||samples.length>101)throw Error('피치 그리기 데이터 오류');
 const map=new Map();for(const s of samples){const p=pitchPoint(s.at,s.cents);map.set(p.at,p);}
 const a=[...map.values()].sort((x,y)=>x.at-y.at),first=a[0],last=a.at(-1),inside=a.filter(p=>p.at>0&&p.at<100);
 const reduced=inside.length<=14?inside:Array.from({length:14},(_,i)=>inside[Math.round(i*(inside.length-1)/13)]);
 return [{at:0,cents:first.cents,shape:'l'},...reduced,{at:100,cents:last.cents,shape:'l'}];
}
export function pitchCoordinates(n,scale,rowHeight,max,p){return {x:n.duration*scale*p.at/100,y:(max-n.tone)*rowHeight+rowHeight/2-p.cents*rowHeight/100};}

// Preserve the grabbed point's initial offset. Screen-pixel rounding and clicking
// the edge of a handle must not jump the stored pitch on the first movement.
export function dragPitchPoint(points,i,dx,dy,width,rowHeight){
 if(!points[i]||!Number.isFinite(width)||width<=0||!Number.isFinite(rowHeight)||rowHeight<=0)throw Error('피치 드래그 범위 오류');
 return movePitchPoint(points,i,points[i].at+finite(dx)*100/width,points[i].cents-finite(dy)*100/rowHeight);
}

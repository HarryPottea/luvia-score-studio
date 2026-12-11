// Research only. Build an isolated single-frame WORLD backend from the pinned
// upstream source. Do not modify the dependency checkout or released engine.
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const [from,to]=process.argv.slice(2);
if(!from||!to||resolve(from)===resolve(to))throw Error('Usage: <WORLD src directory> <separate output directory>');
const root=resolve(to);
// Git on Windows may check out identical source using CRLF. Canonicalize
// line endings only; all other changes still fail the pinned digest checks.
const sourceText=async p=>(await readFile(p,'utf8')).replace(/\r\n/g,'\n');
let cpp=await sourceText(join(from,'synthesisrealtime.cpp')),h=await sourceText(join(from,'world','synthesisrealtime.h'));
const sha=s=>createHash('sha256').update(s).digest('hex');
if(sha(cpp)!=='01403f641a1dce3de564335859b82815162bdee2ae7e25b5fa2288930539f5f2'||sha(h)!=='a0f21ec940cc6e692ef6e4cdce6e920c79ae3faff605bb5816ef19686dc60739')throw Error('Unexpected WORLD revision');
function replace(str,old,next){
 if(str.indexOf(old)<0||str.indexOf(old)!==str.lastIndexOf(old))throw Error('Unexpected WORLD source shape: '+old.slice(0,80));
 return str.replace(old,next);
}
const p=(a,b)=>{cpp=replace(cpp,a,b);};
// Configuration and drain remain upstream except for preallocation.
h=replace(h,'  double *impulse_response;',`  double *impulse_response;
  // Research-only fixed-push render scratch, owned by this synthesizer.
  double *render_scratch;
  double *time_scratch;
  int time_capacity;`);
const ring=cpp.match(/    if \(synth->pulse_locations\[pointer\].*?\n  }\n}/s)?.[0];
if(!ring||!ring.includes('delete[] synth->pulse_locations_index'))throw Error('Unexpected ring layout');
p(ring,'  }\n}');
for(const [i,name] of ['aperiodic_response','periodic_response','spectral_envelope','aperiodic_ratio'].entries()){
 p(`  double *${name} = new double[synth->fft_size];`,`  double *${name} = synth->render_scratch + ${i} * synth->fft_size;`);
 p(`  delete[] ${name};\n`,'');
}
for(const [i,name] of ['total_phase','wrap_phase','wrap_phase_abs','interpolated_f0','time_axis'].entries()){
 const size=i<3?'number_of_samples + synth->handoff':'number_of_samples';
 p(`  double *${name} = new double[${size}];`,`  double *${name} = synth->time_scratch + ${i} * synth->time_capacity;`);
 p(`  delete[] ${name};\n`,'');
}
for(const name of ['coarse_time_axis','coarse_f0','coarse_vuv']){
 p(`  double *${name} = new double[f0_length + synth->handoff];`,`  double ${name}[2];`);
 p(`  delete[] ${name};\n`,'');
}
// After the first push (which initializes handoff only), the upstream histc
// always returns interval 1 for two knots. Keep identical operation ordering.
const oldInterp=`  interp1(coarse_time_axis, coarse_f0, f0_length + synth->handoff, time_axis,
    number_of_samples, interpolated_f0);
  interp1(coarse_time_axis, coarse_vuv, f0_length + synth->handoff, time_axis,
    number_of_samples, synth->interpolated_vuv[pointer]);`;
p(oldInterp,`  const double h = coarse_time_axis[1] - coarse_time_axis[0];
  for (int i = 0; i < number_of_samples; ++i) {
    const double s = (time_axis[i] - coarse_time_axis[0]) / h;
    interpolated_f0[i] = coarse_f0[0] + s * (coarse_f0[1] - coarse_f0[0]);
    synth->interpolated_vuv[pointer][i] =
      coarse_vuv[0] + s * (coarse_vuv[1] - coarse_vuv[0]);
  }`);
p('  // Memory allocations','  synth->time_capacity = static_cast<int>(ceil(synth->frame_period * fs)) + 3;\n  synth->time_scratch = new double[synth->time_capacity * 5];\n  synth->render_scratch = new double[synth->fft_size * 4];\n\n  // Memory allocations');
for(const [name,type] of [['interpolated_vuv','double'],['pulse_locations','double'],['pulse_locations_index','int']]){
 p(`    synth->${name}[i] = NULL;`,`    synth->${name}[i] = new ${type}[synth->time_capacity]();`);
 const typeExpr=name==='interpolated_vuv'?'number_of_samples + 1':'number_of_samples';
 p(`  synth->${name}[pointer] = new ${type}[${typeExpr}];\n`,'');
 p(`  delete[] synth->${name};`,`  for (int i = 0; i < synth->number_of_pointers; ++i) delete[] synth->${name}[i];\n  delete[] synth->${name};`);
}
p('  // Memory allocation\n\n  GetTimeBase','  GetTimeBase');
p('  if (synth->head_pointer - synth->current_pointer2 ==\n    synth->number_of_pointers)','  if (f0_length != 1) return 0;  // Fixed quantum backend accepts one frame.\n  if (synth->head_pointer - synth->current_pointer2 ==\n    synth->number_of_pointers)');
p('  delete[] synth->dc_remover;','  delete[] synth->dc_remover;\n  delete[] synth->render_scratch;\n  delete[] synth->time_scratch;');
await mkdir(join(root,'world'),{recursive:true});
await Promise.all([writeFile(join(root,'synthesisrealtime.cpp'),cpp),writeFile(join(root,'world','synthesisrealtime.h'),h),writeFile(join(root,'LICENSE-WORLD.txt'),await readFile(join(from,'..','LICENSE.txt')))]);

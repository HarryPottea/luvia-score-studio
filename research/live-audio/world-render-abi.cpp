// Research only. Link solely against prepare-world-worklet.mjs's fixed
// single-frame WORLD backend, not the shipping library.
#include "world-render-abi.h"
#include "world/synthesisrealtime.h"
#include <algorithm>
#include <array>
#include <cmath>
#include <memory>
#include <numeric>
#include <vector>

namespace {
constexpr uint32_t rate=48000,hop=480,block=128,maxSamples=rate*30;
constexpr uint32_t framesAhead=10,fft=4096,bins=fft/2+1,ringSlots=8;
bool finiteBound(double x,double lo,double hi){return std::isfinite(x)&&x>=lo&&x<=hi;}
}
struct JwooRender {
  const uint32_t samples,frames,controls;
  WorldSynthesizer synth{};
  bool sealed=false,failed=false;
  uint32_t fed=0,cursor=0,revision=0;
  std::vector<float> source,spectrum,aperiodic;
  std::vector<double> f0,target,cents,wet,applied,formant,gain;
  std::array<double,ringSlots*bins> spectralSlots{},aperiodicSlots{};
  std::array<double*,ringSlots> sp{},ap{};
  std::vector<float> editCents,editWet,editFormant,editGain;
  std::array<float,block> output{};
  explicit JwooRender(uint32_t n,uint32_t f):
    samples(n),frames(f),controls(n/hop+1),
    source(n),spectrum(f*bins),aperiodic(f*bins),f0(f),
    target(f),cents(f),wet(f),applied(f),formant(f),gain(f),editCents(controls),editWet(controls),editFormant(controls),editGain(controls){
    for(uint32_t i=0;i<ringSlots;++i){sp[i]=spectralSlots.data()+i*bins;ap[i]=aperiodicSlots.data()+i*bins;}
    InitializeSynthesizer(rate,10,fft,block,ringSlots,&synth);
  }
  ~JwooRender(){DestroySynthesizer(&synth);}
  JwooRender(const JwooRender&)=delete;
  int step(){
    if(!sealed||failed)return -1;
    if(cursor==samples)return 0;
    bool ready=Synthesis2(&synth);
    for(unsigned k=0;!ready&&fed<frames&&k<8;++k){
      applied[fed]=f0[fed]>0?wet[fed]:0;
      target[fed]=f0[fed]*std::exp2((applied[fed]>0?cents[fed]:0)/1200.0);
      // WORLD retains the two row pointers until current_pointer2 releases
      // the slot. Never overwrite a still-live row, even when AddParameters
      // would otherwise reject it as full.
      if(synth.head_pointer-synth.current_pointer2>=static_cast<int>(ringSlots))break;
      const auto slot=static_cast<uint32_t>(synth.head_pointer)%ringSlots;
      const auto* row=spectrum.data()+fed*bins;
      if(applied[fed]>0&&formant[fed]!=0){
        // Same spectral-envelope coordinate transform as the offline tuner.
        const double ratio=std::exp2(formant[fed]/12.0);
        for(uint32_t k=0;k<bins;++k){
          const double x=std::min(double(bins-1),k/ratio);
          const auto lo=static_cast<uint32_t>(x),hi=std::min(bins-1,lo+1);
          sp[slot][k]=row[lo]+(row[hi]-row[lo])*(x-lo);
        }
      }else std::copy_n(row,bins,sp[slot]);
      std::copy_n(aperiodic.data()+fed*bins,bins,ap[slot]);
      if(!AddParameters(target.data()+fed,1,sp.data()+slot,ap.data()+slot,&synth))break;
      ++fed;
      ready=Synthesis2(&synth);
    }
    if(!ready){failed=true;output.fill(0);return -1;}
    const uint32_t n=std::min(block,samples-cursor);
    for(uint32_t i=0;i<n;++i){
      const uint32_t p=cursor+i,f=p/hop;
      double v=source[p];
      if(applied[f]>0){
        const double frac=static_cast<double>(p%hop)/hop;
        const double incoming=f&&applied[f-1]<=0?frac:1;
        const double mix=(applied[f]+(applied[f+1]-applied[f])*frac)*incoming;
        v=v*(1-mix)+mix*synth.buffer[i];
      }
      const double fraction=static_cast<double>(p%hop)/hop;
      const double db=gain[f]+(gain[f+1]-gain[f])*fraction;
      if(db!=0)v*=std::pow(10.0,db/20.0);
      if(!finiteBound(v,-1,1)){failed=true;output.fill(0);return -1;}
      output[i]=static_cast<float>(v);
    }
    std::fill(output.begin()+n,output.end(),0);
    cursor+=n;return static_cast<int>(n);
  }
};
extern "C" {
JwooRender* jwoo_render_create(uint32_t samples,uint32_t frames,uint32_t fftSize){
  // Analyze 100 ms of zero padding once, to allow WORLD's tail lookahead.
  if(samples<rate/2||samples>maxSamples||frames!=samples/hop+1+framesAhead||fftSize!=fft)return nullptr;
  try{return new JwooRender(samples,frames);}catch(...){return nullptr;}
}
void jwoo_render_destroy(JwooRender* r){delete r;}
float* jwoo_render_source(JwooRender* r){return r&&!r->sealed?r->source.data():nullptr;}
double* jwoo_render_f0(JwooRender* r){return r&&!r->sealed?r->f0.data():nullptr;}
float* jwoo_render_spectrum_f32(JwooRender* r){return r&&!r->sealed?r->spectrum.data():nullptr;}
float* jwoo_render_aperiodic_f32(JwooRender* r){return r&&!r->sealed?r->aperiodic.data():nullptr;}
float* jwoo_render_cents(JwooRender* r){return r?r->editCents.data():nullptr;}
float* jwoo_render_wet(JwooRender* r){return r?r->editWet.data():nullptr;}
float* jwoo_render_formant(JwooRender* r){return r?r->editFormant.data():nullptr;}
float* jwoo_render_gain(JwooRender* r){return r?r->editGain.data():nullptr;}
int jwoo_render_seal(JwooRender* r){
  if(!r||r->sealed)return 0;
  for(const auto x:r->source)if(!finiteBound(x,-1,1))return 0;
  for(const auto x:r->f0)if(x!=0&&!finiteBound(x,50,1600))return 0;
  for(const auto x:r->spectrum)if(!finiteBound(x,0,1e8))return 0;
  for(const auto x:r->aperiodic)if(!finiteBound(x,0,1))return 0;
  r->sealed=true;return 1;
}
int jwoo_render_edit(JwooRender* r,uint32_t revision,uint32_t first,uint32_t count){
  if(!r||!r->sealed||r->failed||revision<=r->revision||!count||
     first>=r->controls||count>r->controls-first)return 0;
  for(uint32_t i=0;i<count;++i)
    if(!finiteBound(r->editCents[i],-600,600)||!finiteBound(r->editWet[i],0,1)||!finiteBound(r->editFormant[i],-3,3)||!finiteBound(r->editGain[i],-12,6))return 0;
  std::copy_n(r->editCents.begin(),count,r->cents.begin()+first);
  std::copy_n(r->editWet.begin(),count,r->wet.begin()+first);
  std::copy_n(r->editFormant.begin(),count,r->formant.begin()+first);
  std::copy_n(r->editGain.begin(),count,r->gain.begin()+first);
  r->revision=revision;return 1;
}
int jwoo_render_seek(JwooRender* r,uint32_t sample){
  if(!r||!r->sealed||r->failed||sample>=r->samples||sample%block)return 0;
  if(sample==0&&r->cursor==0&&r->fed==0)return 1;
  // Restart WORLD just before the requested range. Both the source analysis
  // frame and the output sample lattice must stay aligned to the whole clip.
  constexpr auto alignment=std::lcm(hop,block),warmup=rate/20;
  const auto base=sample>warmup?((sample-warmup)/alignment)*alignment:0;
  RefreshSynthesizer(&r->synth);
  r->fed=base/hop;r->cursor=base;
  std::fill(r->applied.begin(),r->applied.end(),0);
  while(r->cursor<sample)if(r->step()!=block)return 0;
  return 1;
}
const float* jwoo_render_output(JwooRender* r){return r?r->output.data():nullptr;}
int jwoo_render_next(JwooRender* r){return r?r->step():-1;}
uint32_t jwoo_render_position(JwooRender* r){return r?r->cursor:0;}
uint32_t jwoo_render_fed(JwooRender* r){return r?std::min(r->fed,r->controls):0;}
}

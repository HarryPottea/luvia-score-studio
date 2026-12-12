// Standalone Linux contract test; the checked ABI is not yet inside Chromium.
#include "world-stream-fixture.h"
#include "world-render-abi.h"
#include <cassert>
#include <fstream>
#include <limits>
#include <memory>
#include <string>
namespace {
constexpr double pi=3.14159265358979323846;
double measuredPitch(const std::vector<float>& x,size_t lo,size_t hi){
  double prev=-1;std::vector<double> periods;
  for(size_t i=lo;i<hi;++i)if(x[i-1]<=0&&x[i]>0){
    const double at=i-1-x[i-1]/(x[i]-x[i-1]);
    if(prev>=0)periods.push_back(at-prev);
    prev=at;
  }
  assert(periods.size()>8);
  std::sort(periods.begin(),periods.end());return rate/periods[periods.size()/2];
}
}
int main(){
  constexpr uint32_t n=rate*5+17, hop=480, controls=n/hop+1;
  std::vector<float> source(n);
  for(uint32_t i=0;i<n;++i){
    const double v=i/static_cast<double>(rate);
    source[i]=v>=3&&v<3.3?.017*std::sin(i*i*.007):
      .16*std::sin(2*pi*220*v)+.037*std::sin(4*pi*220*v);
  }
  std::vector<double> padded(source.begin(),source.end());padded.resize(n+rate/10);
  auto cached=prepare(padded);
  assert(jwoo_render_create(n,cached.f0.size(),cached.fft/2)==nullptr);
  assert(jwoo_render_create(n,cached.f0.size()-1,cached.fft)==nullptr);
  std::unique_ptr<JwooRender,decltype(&jwoo_render_destroy)> engine(
    jwoo_render_create(n,cached.f0.size(),cached.fft),jwoo_render_destroy);
  assert(engine);auto s=engine.get();assert(jwoo_render_next(s)==-1);
  std::copy(source.begin(),source.end(),jwoo_render_source(s));
  std::copy(cached.f0.begin(),cached.f0.end(),jwoo_render_f0(s));
  const int bins=cached.fft/2+1;
  for(size_t i=0;i<cached.f0.size();++i){
    std::copy_n(cached.sp[i].data(),bins,jwoo_render_spectrum_f32(s)+i*bins);
    std::copy_n(cached.ap[i].data(),bins,jwoo_render_aperiodic_f32(s)+i*bins);
  }
  assert(jwoo_render_seal(s)==1&&jwoo_render_seal(s)==0);
  assert(!jwoo_render_source(s)&&!jwoo_render_f0(s));
  std::vector<float> output;output.reserve(n);
  const auto apply=[&](unsigned rev,float cents,bool wet){
    auto* desired=jwoo_render_cents(s);
    auto* amount=jwoo_render_wet(s);
    std::fill_n(desired,controls,cents);std::fill_n(amount,controls,wet?1.0f:0.0f);
    for(uint32_t i=300;i<330;++i)amount[i]=0;
    assert(jwoo_render_edit(s,rev,0,controls)==1);
    assert(jwoo_render_edit(s,rev,0,controls)==0);
    desired[0]=std::numeric_limits<float>::quiet_NaN();
    assert(jwoo_render_edit(s,rev+1,0,1)==0);
    assert(jwoo_render_edit(s,rev+1,controls,1)==0);
  };
  unsigned phase=0;
  for(;;){
    const uint32_t at=jwoo_render_position(s);
    if(phase==0&&at>=rate){apply(1,200,true);++phase;}
    if(phase==1&&at>=rate*2){apply(2,-200,true);++phase;}
    if(phase==2&&at>=rate*4){apply(3,0,false);++phase;}
    const int got=jwoo_render_next(s);
    assert(got>=0);
    if(got==0)break;
    assert(jwoo_render_position(s)==at+got&&jwoo_render_fed(s)<=controls);
    const float* block=jwoo_render_output(s);output.insert(output.end(),block,block+got);
    for(int i=got;i<128;++i)assert(block[i]==0);
  }
  assert(output.size()==n&&phase==3);
  assert(std::equal(source.begin(),source.begin()+rate,output.begin()));
  assert(std::equal(source.begin()+3*rate,source.begin()+33*rate/10,output.begin()+3*rate));
  assert(std::equal(source.begin()+42*rate/10,source.end(),output.begin()+42*rate/10));
  const auto up=1200*std::log2(measuredPitch(output,65*rate/50,90*rate/50)/220);
  const auto down=1200*std::log2(measuredPitch(output,111*rate/50,137*rate/50)/220);
  assert(std::abs(up-200)<15&&std::abs(down+200)<15);
  assert(jwoo_render_seek(s,n)==0&&jwoo_render_seek(s,rate+1)==0);
  assert(jwoo_render_seek(s,rate*2)==1&&jwoo_render_position(s)==rate*2);
  assert(jwoo_render_next(s)==128);
  assert(std::equal(source.begin()+rate*2,source.begin()+rate*2+128,jwoo_render_output(s)));
  apply(4,300,true);
  assert(jwoo_render_seek(s,4*rate)==1&&jwoo_render_position(s)==4*rate);
  std::vector<float> seekWet;
  while(seekWet.size()<12000){
    assert(jwoo_render_next(s)==128);
    const auto* pcm=jwoo_render_output(s);seekWet.insert(seekWet.end(),pcm,pcm+128);
  }
  assert(std::abs(1200*std::log2(measuredPitch(seekWet,2000,11000)/220)-300)<15);
  assert(jwoo_render_seek(s,0)==1&&jwoo_render_position(s)==0);
  // Gain-only is dry source multiplied by the exact envelope-weighted dB.
  std::fill_n(jwoo_render_cents(s),controls,0.0f);
  std::fill_n(jwoo_render_wet(s),controls,0.0f);
  std::fill_n(jwoo_render_formant(s),controls,0.0f);
  std::fill_n(jwoo_render_gain(s),controls,-6.0f);
  assert(jwoo_render_edit(s,5,0,controls)==1);
  assert(jwoo_render_seek(s,rate)==1&&jwoo_render_next(s)==128);
  for(unsigned i=0;i<128;i++)assert(std::abs(jwoo_render_output(s)[i]-source[rate+i]*std::pow(10.0,-6.0/20.0))<1e-7);
  jwoo_render_gain(s)[0]=7;
  assert(jwoo_render_edit(s,6,0,1)==0);
  std::fill_n(jwoo_render_gain(s),controls,0.0f);
  std::fill_n(jwoo_render_wet(s),controls,1.0f);
  std::fill_n(jwoo_render_formant(s),controls,0.0f);
  assert(jwoo_render_edit(s,6,0,controls)==1);
  assert(jwoo_render_seek(s,rate)==1);
  std::vector<float> unshifted,shifted;
  while(unshifted.size()<12000){assert(jwoo_render_next(s)==128);const auto* p=jwoo_render_output(s);unshifted.insert(unshifted.end(),p,p+128);}
  std::fill_n(jwoo_render_formant(s),controls,3.0f);
  assert(jwoo_render_edit(s,7,0,controls)==1);
  assert(jwoo_render_seek(s,rate)==1);
  while(shifted.size()<12000){assert(jwoo_render_next(s)==128);const auto* p=jwoo_render_output(s);shifted.insert(shifted.end(),p,p+128);}
  double diff=0;for(size_t i=0;i<shifted.size();i++)diff+=std::abs(shifted[i]-unshifted[i]);
  assert(diff>1.0);
  assert(std::abs(1200*std::log2(measuredPitch(shifted,2000,11000)/220))<15);
  std::fill_n(jwoo_render_wet(s),controls,0.0f);
  std::fill_n(jwoo_render_formant(s),controls,0.0f);
  assert(jwoo_render_edit(s,8,0,controls)==1&&jwoo_render_seek(s,rate)==1&&jwoo_render_next(s)==128);
  assert(std::equal(source.begin()+rate,source.begin()+rate+128,jwoo_render_output(s)));
  std::cout<<"LIVE_FORMANT_GAIN_ABI_PASS\\n";
  std::cout<<"{\"samples\":"<<n<<",\"upCents\":"<<up<<",\"downCents\":"<<down
    <<",\"dryAndUndoByteExact\":true,\"physicalLatencyMeasured\":false}\n";
}

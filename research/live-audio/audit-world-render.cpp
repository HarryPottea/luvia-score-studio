// Linux fixture. Compare identical prepared-WORLD schedules, with local-only
// allocation accounting around the two callbacks proposed for the worklet.
#include "world-stream-fixture.h"
#include <cstdlib>
#include <fstream>
#include <new>
static bool auditing=false;
static size_t allocations=0,releases=0;
void* operator new(std::size_t n) {
  if(auditing) ++allocations;
  if(auto p=std::malloc(n?n:1))return p;
  throw std::bad_alloc{};
}
void* operator new[](std::size_t n) {return ::operator new(n);}
void operator delete(void* p) noexcept {if(auditing&&p)++releases;std::free(p);}
void operator delete[](void* p) noexcept {::operator delete(p);}
void operator delete(void* p,std::size_t) noexcept {::operator delete(p);}
void operator delete[](void* p,std::size_t) noexcept {::operator delete(p);}
int main(int argc,char** argv){
 try {
  if(argc<3||argc>4||(std::string(argv[1])!="baseline"&&std::string(argv[1])!="fixed"))
    throw std::runtime_error("usage: baseline|fixed output.f64 [authorized-48k-mono.f32]");
  std::vector<double> pcm;
  if(argc==4){
    std::ifstream in(argv[3],std::ios::ate|std::ios::binary);
    const auto n=static_cast<std::streamoff>(in.tellg());
    if(!in||n<rate*2||n>rate*12*4||n%4)throw std::runtime_error("invalid fixture");
    in.seekg(0);std::vector<float> f(n/4);
    if(!in.read(reinterpret_cast<char*>(f.data()),n))throw std::runtime_error("input unavailable");
    if(!std::all_of(f.begin(),f.end(),[](float x){return std::isfinite(x)&&std::abs(x)<=1;}))
      throw std::runtime_error("fixture amplitude");
    pcm.assign(f.begin(),f.end());
  } else {
    pcm.resize(12*rate); double phase=0;
    for(size_t i=0;i<pcm.size();++i){
      const double t=static_cast<double>(i)/rate;
      const double hz=t<4?95:t<8?210:355;
      phase+=6.283185307179586*hz*(1+.035*std::sin(29*t))/rate;
      pcm[i]=std::fmod(t,.8)<.13?.015*std::sin(i*i*.013):.17*(std::sin(phase)+.21*std::sin(2*phase));
    }
  }
  const auto frames=pcm.size();pcm.resize(frames+rate/10);
  const auto features=prepare(pcm);
  auto p=features.spp, a=features.app; auto target=features.f0;
  Engine engine(features.fft);
  std::ofstream output(argv[2],std::ios::binary);
  size_t fed=0,cursor=0;
  std::vector<double> times;times.reserve((frames+quantum-1)/quantum);
  const double edits[]={0,200,-300,75,0};
  const auto push=[&]{
    target[fed]*=std::exp2(edits[std::min<size_t>(4,5*cursor/frames)]/1200.0);
    return AddParameters(target.data()+fed,1,p.data()+fed,a.data()+fed,&engine.value);
  };
  using clock=std::chrono::steady_clock;
  while(cursor<frames){
    const auto started=clock::now();auditing=true;
    auto ready=Synthesis2(&engine.value);
    while(!ready&&fed<target.size()){
      if(!push()){auditing=false;throw std::runtime_error("ring could not accept source frame");}
      ++fed;ready=Synthesis2(&engine.value);
    }
    auditing=false;
    if(!ready)throw std::runtime_error("ended before exact last sample");
    times.push_back(std::chrono::duration<double,std::milli>(clock::now()-started).count());
    const size_t n=std::min<size_t>(quantum,frames-cursor);
    for(size_t k=0;k<n;++k)if(!std::isfinite(engine.value.buffer[k]))throw std::runtime_error("invalid PCM");
    output.write(reinterpret_cast<const char*>(engine.value.buffer),n*sizeof(double));cursor+=n;
  }
  if(!output)throw std::runtime_error("output failed");
  const bool fixed=std::string(argv[1])=="fixed";
  if(fixed?(allocations||releases):(!allocations||!releases))throw std::runtime_error("unexpected allocation result");
  std::sort(times.begin(),times.end());
  std::cout<<"{\"frames\":"<<frames<<",\"allocations\":"<<allocations<<",\"releases\":"<<releases
    <<",\"computeP95Ms\":"<<times[static_cast<size_t>(std::ceil(times.size()*.95))-1]
    <<",\"computeMaxMs\":"<<times.back()<<",\"physicalLatencyMeasured\":false}\n";
 }catch(const std::exception& e){std::cerr<<e.what()<<"\n";return 1;}
}

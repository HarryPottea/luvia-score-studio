// Research-only mono PCM processor. No synthesis-engine dependency.
#include "signalsmith-stretch.h"
#include <algorithm>
#include <cmath>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <vector>
static std::vector<float> load(const char *p, size_t max) {
 std::ifstream f(p,std::ios::binary|std::ios::ate);
 if(!f) throw std::runtime_error("input");
 const auto size=f.tellg();
 if(size<=0 || size%4 || size>std::streamoff(max*4)) throw std::runtime_error("size");
 std::vector<float> v(static_cast<size_t>(size)/4);
 f.seekg(0); f.read(reinterpret_cast<char*>(v.data()),size);
 if(!f) throw std::runtime_error("read");
 for(float n:v) if(!std::isfinite(n)) throw std::runtime_error("nonfinite");
 return v;
}
int main(int argc,char **argv) {
 try {
  if(argc!=8) throw std::runtime_error("usage: input.f32 curve.f32 output.f32 rate ratio formantSemitones baseHz");
  const int rate=std::stoi(argv[4]); const double ratio=std::stod(argv[5]);
  const float formant=std::stof(argv[6]),baseHz=std::stof(argv[7]);
  if(rate<16000||rate>96000||!std::isfinite(ratio)||ratio<.75||ratio>1.5||
     !std::isfinite(formant)||std::abs(formant)>3||!std::isfinite(baseHz)||baseHz<50||baseHz>800)
    throw std::runtime_error("parameter");
  auto in=load(argv[1],rate*180u),curve=load(argv[2],rate*180u);
  const int n=int(in.size()),outN=int(std::llround(n*ratio));
  if(curve.size()!=in.size()) throw std::runtime_error("curve length");
  for(float c:curve) if(std::abs(c)>300) throw std::runtime_error("curve range");
  signalsmith::stretch::SignalsmithStretch<float> s(42);
  s.presetDefault(1,rate);
  s.setFormantBase(baseHz/rate);s.setFormantSemitones(formant,true);
  const int il=s.inputLatency(),ol=s.outputLatency();
  if(il<0||ol<0||n<il) throw std::runtime_error("short input");
  std::vector<float> out(outN+ol);
  in.resize(n+il,0);
  float *seek[]={in.data()};s.seek(seek,il,1/ratio);
  int pos=0,written=0;
  while(pos<n){
   const int end=std::min(n,pos+256),endOut=int(std::llround(end*ratio)),count=endOut-written;
   // seek(inputLatency) puts the processing clock at input sample zero.
   // The raw output already has outputLatency samples of pre-roll, which
   // are removed below. Adding outputLatency again advances automation.
   const int control=std::clamp(pos+(end-pos)/2,0,n-1);
   s.setTransposeSemitones(curve[control]/100.f);
   float *src[]={in.data()+il+pos},*dst[]={out.data()+written};
   s.process(src,end-pos,dst,count);pos=end;written=endOut;
  }
  float *tail[]={out.data()+outN};s.flush(tail,ol);
  std::ofstream f(argv[3],std::ios::binary|std::ios::trunc);
  for(int i=0;i<outN;i++)if(!std::isfinite(out[i+ol]))throw std::runtime_error("nonfinite output");
  f.write(reinterpret_cast<const char*>(out.data()+ol),std::streamsize(outN)*4);
  if(!f)throw std::runtime_error("write");
  std::cout<<"inputLatency="<<il<<" outputLatency="<<ol<<"\n";return 0;
 }catch(const std::exception& e){std::cerr<<e.what()<<"\n";return 2;}
}

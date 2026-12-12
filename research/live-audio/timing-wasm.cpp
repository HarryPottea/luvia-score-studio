// Candidate monitor only: identical Signalsmith seed, padding, transpose,
// chunk and flush algorithm to vocal-engine/analysis/timing.cpp, in memory.
#include "signalsmith-stretch.h"
#include <algorithm>
#include <cmath>
#include <vector>
#include <cstdint>
extern "C" int jwoo_stretch_region(const float* input,int n,float* output,int outN){
 if(!input||!output||n<=0||n>30*48000||outN<=0||outN>45*48000)return 0;
 const double ratio=double(outN)/n;if(ratio<.75||ratio>1.5)return 0;
 try{
  std::vector<float> source(input,input+n);
  for(float x:source)if(!std::isfinite(x)||std::abs(x)>1.000001)return 0;
  signalsmith::stretch::SignalsmithStretch<float> s(42);s.presetDefault(1,48000);
  s.setTransposeSemitones(0);s.setFormantSemitones(0,true);
  const int il=s.inputLatency(),ol=s.outputLatency();if(il<0||ol<0)return 0;
  source.resize(n+il,0);std::vector<float> out(outN+ol,0);
  float* seek[]={source.data()};s.seek(seek,il,1/ratio);
  int pos=0,written=0;
  while(pos<n){const int end=std::min(n,pos+256),endOut=int(std::llround(end*ratio)),count=endOut-written;
   float* src[]={source.data()+il+pos},*dst[]={out.data()+written};
   s.process(src,end-pos,dst,count);pos=end;written=endOut;
  }
  float* tail[]={out.data()+outN};s.flush(tail,ol);
  for(int i=0;i<outN;i++){if(!std::isfinite(out[i+ol]))return 0;output[i]=out[i+ol];}
  return 1;
 }catch(...){return 0;}
}

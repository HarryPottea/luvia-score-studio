// Signalsmith time stretch only, exact requested output count, no AI calls.
#include "signalsmith-stretch.h"
#include <algorithm>
#include <cmath>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>
int stretchRegion(int argc,char** argv){
 if(argc!=6)throw std::runtime_error("usage: --stretch input output rate outputFrames");
 const int rate=std::stoi(argv[4]),outN=std::stoi(argv[5]);
 if(rate<16000||rate>96000||outN<=0||outN>45*rate)throw std::runtime_error("bounds");
 std::ifstream f(argv[2],std::ios::binary|std::ios::ate);if(!f)throw std::runtime_error("input");
 auto size=f.tellg();if(size<=0||size%4||size>std::streamoff(rate)*30*4)throw std::runtime_error("length");
 const int n=int(size/4);const double ratio=double(outN)/n;
 if(ratio<.75||ratio>1.5)throw std::runtime_error("ratio");
 std::vector<float> source(n);f.seekg(0);f.read(reinterpret_cast<char*>(source.data()),size);if(!f)throw std::runtime_error("read");
 for(float x:source)if(!std::isfinite(x)||std::abs(x)>1.000001)throw std::runtime_error("sample");
 signalsmith::stretch::SignalsmithStretch<float> s(42);s.presetDefault(1,rate);
 s.setTransposeSemitones(0);s.setFormantSemitones(0,true);
 const int il=s.inputLatency(),ol=s.outputLatency();
 if(il<0||ol<0)throw std::runtime_error("latency");
 // Pad short input with zeros rather than reading beyond its end.
 source.resize(n+il,0);std::vector<float> out(outN+ol,0);
 float* seek[]={source.data()};s.seek(seek,il,1/ratio);
 int pos=0,written=0;
 while(pos<n){const int end=std::min(n,pos+256),endOut=int(std::llround(end*ratio)),count=endOut-written;
  float* src[]={source.data()+il+pos},*dst[]={out.data()+written};
  s.process(src,end-pos,dst,count);pos=end;written=endOut;
 }
 float* tail[]={out.data()+outN};s.flush(tail,ol);
 for(int i=0;i<outN;i++)if(!std::isfinite(out[i+ol]))throw std::runtime_error("nonfinite output");
 std::ofstream result(argv[3],std::ios::binary|std::ios::trunc);result.write(reinterpret_cast<const char*>(out.data()+ol),std::streamsize(outN)*4);if(!result)throw std::runtime_error("write");
 return 0;
}

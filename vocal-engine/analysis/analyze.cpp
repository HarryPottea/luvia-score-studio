// Native bounded, monophonic WORLD DIO + StoneMask analysis. No AI synthesis.
#include "world/dio.h"
#include "world/stonemask.h"
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <limits>
#include <stdexcept>
#include <string>
#include <vector>
int tune(int argc,char** argv);
int stretchRegion(int argc,char** argv);
int main(int argc,char** argv){
 try{
  if(argc>1&&std::string(argv[1])=="--tune")return tune(argc,argv);
  if(argc>1&&std::string(argv[1])=="--stretch")return stretchRegion(argc,argv);
  if(argc!=4)throw std::runtime_error("usage: input.raw rate frames");
  int rate=std::stoi(argv[2]),frames=std::stoi(argv[3]);
  if(rate<16000||rate>96000||rate%100||frames<=0||frames>rate*610)throw std::runtime_error("bounds");
  std::ifstream in(argv[1],std::ios::binary|std::ios::ate);
  if(!in||in.tellg()!=std::streamoff(frames)*4)throw std::runtime_error("input length");
  const int hop=rate/100,count=(frames+hop-1)/hop,block=1000,context=30;
  DioOption options;InitializeDioOption(&options);options.frame_period=10;options.f0_floor=65;options.f0_ceil=1100;
  std::cout<<std::fixed<<std::setprecision(5)<<"[";
  for(int first=0;first<count;first+=block){
   int last=std::min(count,first+block),from=std::max(0,first-context),to=std::min(count,last+context);
   int length=(to-from)*hop,available=std::min(length,frames-from*hop);
   // Pad the ending bin and short clips. Fixed overlap keeps analysis seams bounded.
   int padded=std::max(length,rate*6/10);
   std::vector<float> raw(available);std::vector<double> x(padded,0.0);
   in.clear();in.seekg(std::streamoff(from)*hop*4);in.read(reinterpret_cast<char*>(raw.data()),std::streamsize(available)*4);
   if(!in)throw std::runtime_error("read");
   double total=0;
   for(int i=0;i<available;i++){double v=raw[i];if(!std::isfinite(v)||std::abs(v)>1.000001)throw std::runtime_error("sample");x[i]=v;total+=v*v;}
   int n=GetSamplesForDIO(rate,padded,options.frame_period);
   std::vector<double> t(n),f(n),refined(n);
   if(total>1e-10){Dio(x.data(),padded,rate,&options,t.data(),f.data());StoneMask(x.data(),padded,rate,t.data(),f.data(),n,refined.data());}
   for(int j=first;j<last;j++){
    const int k=j-from,start=k*hop,end=std::min(start+hop,available);
    double lo=1,hi=-1,power=0;
    for(int i=start;i<end;i++){lo=std::min(lo,x[i]);hi=std::max(hi,x[i]);power+=x[i]*x[i];}
    if(end<=start)throw std::runtime_error("empty bin");
    double rms=std::sqrt(power/(end-start)),hz=refined.at(k);
    if(!std::isfinite(hz)||hz<65||hz>1100||rms<1e-5)hz=0;
    if(j)std::cout<<",";
    std::cout<<"["<<hz<<","<<lo<<","<<hi<<","<<rms<<"]";
   }
  }
  std::cout<<"]\n";return 0;
 }catch(const std::exception& e){std::cerr<<e.what()<<"\n";return 2;}
}

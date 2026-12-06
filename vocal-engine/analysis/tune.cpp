// Bounded WORLD processing of original PCM; preserve unaffected and unvoiced samples.
#include "world/dio.h"
#include "world/stonemask.h"
#include "world/cheaptrick.h"
#include "world/d4c.h"
#include "world/synthesis.h"
#include <algorithm>
#include <cmath>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>
struct Control {float shift,formant,gain,dsp,amp;};
static_assert(sizeof(Control)==20,"raw control format");
static double blend(double a,double b,double u){return a+(b-a)*u;}
static void check(double x,double a,double b){if(!std::isfinite(x)||x<a||x>b)throw std::runtime_error("invalid control/sample");}
int tune(int argc,char** argv){
 if(argc!=7)throw std::runtime_error("usage: --tune raw controls output rate frames");
 int rate=std::stoi(argv[5]),frames=std::stoi(argv[6]);
 if(rate<16000||rate>96000||rate%100||frames<=0||frames>rate*610)throw std::runtime_error("bounds");
 const int hop=rate/100,count=(frames+hop-1)/hop;
 std::ifstream in(argv[2],std::ios::binary|std::ios::ate),ctrl(argv[3],std::ios::binary|std::ios::ate);
 if(!in||!ctrl||in.tellg()!=std::streamoff(frames)*4||ctrl.tellg()!=std::streamoff(count)*20)throw std::runtime_error("length");
 std::vector<Control> c(count);ctrl.seekg(0);ctrl.read(reinterpret_cast<char*>(c.data()),std::streamsize(count)*20);if(!ctrl)throw std::runtime_error("controls read");
 for(const auto& v:c){check(v.shift,-600,600);check(v.formant,-3,3);check(v.gain,-12,6);check(v.dsp,0,1);check(v.amp,0,1);}
 std::ofstream out(argv[4],std::ios::binary|std::ios::trunc);if(!out)throw std::runtime_error("output");
 // Separate edit islands with 300 ms context; avoid independently resynthesizing
 // adjacent segments at hard block boundaries. Bound each native spectral pass.
 const int block=500,context=30;
 DioOption opt;InitializeDioOption(&opt);opt.frame_period=10;opt.f0_floor=65;opt.f0_ceil=1100;
 CheapTrickOption ct;InitializeCheapTrickOption(rate,&ct);ct.f0_floor=65;ct.fft_size=GetFFTSizeForCheapTrick(rate,&ct);
 D4COption dc;InitializeD4COption(&dc);const int bins=ct.fft_size/2+1;
 // Each block includes overlapping context. Blend two resynthesized blocks
 // at seams through a short original-PCM transition (quality gate at stage 7).
 for(int first=0;first<count;first+=block){
  int last=std::min(count,first+block),from=std::max(0,first-context),to=std::min(count,last+context);
  int available=std::min((to-from)*hop,frames-from*hop),length=std::max(available,rate*6/10);
  std::vector<float> raw(available);in.clear();in.seekg(std::streamoff(from)*hop*4);in.read(reinterpret_cast<char*>(raw.data()),std::streamsize(available)*4);if(!in)throw std::runtime_error("raw read");
  for(float v:raw)check(v,-1.000001,1.000001);
  bool dsp=false;for(int j=first;j<std::min(count,last+1);j++)dsp=dsp||c[j].dsp>0;
  std::vector<double> y(length),f;int n=0;
  if(dsp){
   std::vector<double> x(length,0);std::copy(raw.begin(),raw.end(),x.begin());
   n=GetSamplesForDIO(rate,length,10);std::vector<double> t(n),rough(n);f.resize(n);
   Dio(x.data(),length,rate,&opt,t.data(),rough.data());StoneMask(x.data(),length,rate,t.data(),rough.data(),n,f.data());
   std::vector<std::vector<double>> sp(n,std::vector<double>(bins)),ap(n,std::vector<double>(bins));std::vector<double*> spp(n),app(n);
   for(int j=0;j<n;j++){spp[j]=sp[j].data();app[j]=ap[j].data();}
   CheapTrick(x.data(),length,rate,t.data(),f.data(),n,&ct,spp.data());D4C(x.data(),length,rate,t.data(),f.data(),n,ct.fft_size,&dc,app.data());
   std::vector<double> target=f;
   for(int j=0;j<n;j++){
    auto v=c[std::min(count-1,from+j)];
    if(f[j]>0&&v.dsp>0){
     target[j]=f[j]*std::pow(2.0,v.shift/1200.0);
     if(v.formant!=0){auto original=sp[j];double ratio=std::pow(2.0,v.formant/12.0);for(int k=0;k<bins;k++){double idx=std::min(double(bins-1),k/ratio);int lo=int(idx),hi=std::min(bins-1,lo+1);sp[j][k]=blend(original[lo],original[hi],idx-lo);}}
    }
   }
   Synthesis(target.data(),n,spp.data(),ct.fft_size,app.data(),10,rate,length,y.data());
  }
  const int start=first*hop,stop=std::min(last*hop,frames);std::vector<float> result(stop-start);
  for(int i=start;i<stop;i++){
   int j=i/hop,k=std::min(j+1,count-1),local=i-from*hop;double u=double(i%hop)/hop;
   auto a=c[j],b=c[k];double mix=blend(a.dsp,b.dsp,u),gain=blend(a.gain*a.amp,b.gain*b.amp,u);
   // A 10ms edge taper makes samples outside processed windows unchanged.
   double z=raw[local];
   if(dsp&&mix>0){
    int q=std::min(n-1,local/hop),r=std::min(n-1,q+1);
    double voiced=blend(f[q]>0?1.0:0.0,f[r]>0?1.0:0.0,u);
    double seam=1.0;
    if(first>0)seam=std::min(seam,double(i-start)/hop);
    if(last<count)seam=std::min(seam,double(stop-i)/hop);
    z=blend(z,y[local],mix*voiced*std::clamp(seam,0.0,1.0));
   }
   z*=std::pow(10.0,gain/20.0);
   // Reject clipping rather than silently normalize unrelated notes.
   if(!std::isfinite(z)||z>32767.0/32768.0+0.0000001||z< -1.0000001)throw std::runtime_error("tuned peak exceeds PCM range");
   result[i-start]=float(z);
  }
  out.write(reinterpret_cast<const char*>(result.data()),std::streamsize(result.size())*4);if(!out)throw std::runtime_error("write");
 }
 out.close();if(!out)throw std::runtime_error("close");
 return 0;
}

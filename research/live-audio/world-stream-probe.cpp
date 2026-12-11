// Stage 1 research only: exercise the pinned WORLD streaming API with
// precomputed acoustic features. No desktop audio I/O or production changes.
#include "world/cheaptrick.h"
#include "world/d4c.h"
#include "world/dio.h"
#include "world/stonemask.h"
#include "world/synthesisrealtime.h"
#include <algorithm>
#include <chrono>
#include <cmath>
#include <iomanip>
#include <iostream>
#include <stdexcept>
#include <vector>
using Clock = std::chrono::steady_clock;
static double ms(Clock::time_point a) {
  return std::chrono::duration<double,std::milli>(Clock::now()-a).count();
}
constexpr int rate=48000, seconds=3, quantum=128, framesPerPush=4;
constexpr double pi=3.14159265358979323846;
struct Prepared {
  std::vector<double> f0, t;
  std::vector<std::vector<double>> sp, ap;
  std::vector<double*> spp, app;
  int fft;
};
static Prepared prepare(const std::vector<double>& pcm) {
  Prepared p;
  DioOption dio; InitializeDioOption(&dio);
  dio.frame_period=10; dio.f0_floor=65; dio.f0_ceil=1100;
  const int count=GetSamplesForDIO(rate,pcm.size(),10);
  p.t.resize(count); p.f0.resize(count);
  std::vector<double> rough(count);
  Dio(pcm.data(),pcm.size(),rate,&dio,p.t.data(),rough.data());
  StoneMask(pcm.data(),pcm.size(),rate,p.t.data(),rough.data(),count,p.f0.data());
  CheapTrickOption ct; InitializeCheapTrickOption(rate,&ct); ct.f0_floor=65;
  p.fft=ct.fft_size=GetFFTSizeForCheapTrick(rate,&ct);
  p.sp.assign(count,std::vector<double>(p.fft/2+1));
  p.ap.assign(count,std::vector<double>(p.fft/2+1));
  for(int i=0;i<count;++i) { p.spp.push_back(p.sp[i].data()); p.app.push_back(p.ap[i].data()); }
  CheapTrick(pcm.data(),pcm.size(),rate,p.t.data(),p.f0.data(),count,&ct,p.spp.data());
  D4COption d; InitializeD4COption(&d);
  D4C(pcm.data(),pcm.size(),rate,p.t.data(),p.f0.data(),count,p.fft,&d,p.app.data());
  return p;
}
struct Engine {
  WorldSynthesizer value{};
  explicit Engine(int fft) { InitializeSynthesizer(rate,10,fft,quantum,8,&value); }
  ~Engine(){ DestroySynthesizer(&value); }
  Engine(const Engine&)=delete; Engine& operator=(const Engine&)=delete;
};
static double pitch(const std::vector<double>& x,double from,double to) {
  int lo=static_cast<int>(from*rate),hi=static_cast<int>(to*rate);
  if(lo<1||hi>=static_cast<int>(x.size())) throw std::runtime_error("measurement window out of range");
  std::vector<double> crossings;
  for(int i=lo;i<hi;++i) if(x[i-1]<=0&&x[i]>0) crossings.push_back(i-1-x[i-1]/(x[i]-x[i-1]));
  if(crossings.size()<10) throw std::runtime_error("insufficient voiced crossings");
  std::vector<double> periods;
  for(size_t i=1;i<crossings.size();++i) periods.push_back(crossings[i]-crossings[i-1]);
  std::sort(periods.begin(),periods.end());
  return rate/periods[periods.size()/2];
}
static double percentile(std::vector<double> v,double p){
  if(v.empty()) throw std::runtime_error("no timings");
  std::sort(v.begin(),v.end());return v[static_cast<size_t>(std::ceil(p*v.size()))-1];
}
int main() {
 try {
  std::vector<double> pcm(rate*seconds);
  for(size_t i=0;i<pcm.size();++i) {
    const double phase=2*pi*220*i/rate;
    pcm[i]=.16*std::sin(phase)+.02*std::sin(phase*2);
  }
  const auto start=Clock::now();
  auto p=prepare(pcm);
  const double preparationMs=ms(start);
  Engine e(p.fft);
  std::vector<double> output,pushMs,blockMs;
  auto target=p.f0;
  int pos=0; constexpr int changeFrame=110;
  while(pos<static_cast<int>(target.size())) {
    const int n=std::min(framesPerPush,static_cast<int>(target.size())-pos);
    auto a=Clock::now();
    for(int i=pos;i<pos+n;++i) if(i>=changeFrame) target[i]*=std::exp2(200.0/1200.0);
    if(!AddParameters(target.data()+pos,n,p.spp.data()+pos,p.app.data()+pos,&e.value))
      throw std::runtime_error("WORLD ring buffer refused features");
    pushMs.push_back(ms(a));
    pos+=n;
    for(;;) {
      a=Clock::now();
      if(!Synthesis2(&e.value)) break;  // needs additional lookahead
      blockMs.push_back(ms(a));
      output.insert(output.end(),e.value.buffer,e.value.buffer+quantum);
    }
  }
  double before=pitch(output,.35,.85),after=pitch(output,1.4,2.3);
  double delta=1200*std::log2(after/before);
  if(std::abs(before-220)>3||std::abs(delta-200)>15) throw std::runtime_error("pitch change not measured");
  for(double v:output) if(!std::isfinite(v)||std::abs(v)>1) throw std::runtime_error("invalid output");
  std::cout<<std::fixed<<std::setprecision(4)
    <<"{\"sourceSeconds\":"<<seconds<<",\"sampleRate\":"<<rate
    <<",\"featurePreparationMs\":"<<preparationMs
    <<",\"featurePushP95Ms\":"<<percentile(pushMs,.95)
    <<",\"synthesisBlockP95Ms\":"<<percentile(blockMs,.95)
    <<",\"synthesisBlockMaxMs\":"<<percentile(blockMs,1)
    <<",\"samplesPerBlock\":"<<quantum<<",\"streamedBlocks\":"<<blockMs.size()
    <<",\"beforeHz\":"<<before<<",\"afterHz\":"<<after<<",\"changeCents\":"<<delta
    <<",\"physicalLatencyMeasured\":false}\n";
 } catch(const std::exception& ex){std::cerr<<ex.what()<<"\n";return 1;}
}

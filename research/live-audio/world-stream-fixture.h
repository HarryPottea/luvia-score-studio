#pragma once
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
constexpr int rate=48000, quantum=128;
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

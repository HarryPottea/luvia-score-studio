// Experimental, private subprocess protocol. Not linked into the shipped app.
#include "world-stream-fixture.h"
#include <cstdint>
#include <fstream>
#include <sstream>
#include <string>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

// WAV/transport integration will provide rate conversion and original bypass.
// This proof holds one immutable, bounded 48k source and an updateable F0 lane.
constexpr int maxFrames=rate*12;
constexpr int maxPullBlocks=8;
static_assert(sizeof(float)==4);
struct Worker {
  std::vector<double> source;
  Prepared features;
  Engine synth;
  std::vector<double> target, offsets, wet, applied;
  bool blendSource=false;
  size_t fed=0, cursor=0;
  uint64_t revision=0;

  // Give the analyzer/synthesizer bounded lookahead at EOF without emitting padding.
  static Prepared prepareSource(const std::vector<double>& pcm,bool pad) {
    if(!pad)return prepare(pcm);
    auto buffered=pcm; buffered.resize(pcm.size()+rate/10);
    return prepare(buffered);
  }
  size_t controlFrames() const {return source.size()/(rate/100)+1;}
  explicit Worker(std::vector<double> pcm,bool dry):
    source(std::move(pcm)), features(prepareSource(source,dry)),synth(features.fft),
    target(features.f0), offsets(target.size()),wet(target.size()),applied(target.size()) {blendSource=dry;}

  void patch(uint64_t rev,size_t start,size_t n,std::istream& in,bool mix) {
    if(rev<=revision||!n||n>128||start>=controlFrames()||n>controlFrames()-start||(mix&&revision&&!blendSource)||(!mix&&blendSource))
      throw std::runtime_error("patch bounds or stale revision");
    std::vector<double> pending(n),mixes(n);
    for(size_t i=0;i<n;++i) {
      if(!(in>>pending[i])||!std::isfinite(pending[i])||std::abs(pending[i])>600)
        throw std::runtime_error("bad cents");
      if(mix&&(!(in>>mixes[i])||!std::isfinite(mixes[i])||mixes[i]<0||mixes[i]>1))
        throw std::runtime_error("bad wet envelope");
    }
    std::string extra;
    if(in>>extra) throw std::runtime_error("trailing field");
    std::copy(pending.begin(),pending.end(),offsets.begin()+start);
    if(mix){blendSource=true;std::copy(mixes.begin(),mixes.end(),wet.begin()+start);}
    revision=rev;
    std::cout<<"OK "<<revision<<' '<<std::min(fed,controlFrames())<<'\n'<<std::flush;
  }

  void pull(size_t blocks) {
    if(!blocks||blocks>maxPullBlocks) throw std::runtime_error("pull bounds");
    std::vector<float> pcm;
    pcm.reserve(blocks*quantum);
    for(size_t i=0;i<blocks;++i) {
      if(cursor>=source.size()||(!blendSource&&cursor+quantum>source.size())) break;
      const size_t span=std::min<size_t>(quantum,source.size()-cursor);
      bool ready=Synthesis2(&synth.value);
      while(!ready&&fed<target.size()) {
        applied[fed]=features.f0[fed]>0?wet[fed]:0;
        const double cents=(!blendSource||applied[fed]>0)?offsets[fed]:0;
        target[fed]=features.f0[fed]*std::exp2(cents/1200.0);
        if(!AddParameters(target.data()+fed,1,features.spp.data()+fed,features.app.data()+fed,&synth.value))
          throw std::runtime_error("WORLD queue is full before a block is ready");
        ++fed;
        ready=Synthesis2(&synth.value);
      }
      if(!ready) break;
      for(size_t j=0;j<span;++j) {
        double out=synth.value.buffer[j];
        if(blendSource) {
          const size_t hop=rate/100, sample=cursor+j, index=sample/hop;
          const size_t next=std::min(index+1,applied.size()-1);
          const double frac=static_cast<double>(sample%hop)/hop;
          // A masked or unvoiced frame stays dry. Ramp down before entering
          // it, and scale from dry inside the next allowed frame.
          double mix=0;
          if(applied[index]>0) {
            const double incoming=index&&applied[index-1]<=0?frac:1;
            mix=(applied[index]+(applied[next]-applied[index])*frac)*incoming;
          }
          out=mix>0?source[sample]*(1-mix)+out*mix:source[sample];
        }
        if(!std::isfinite(out)||std::abs(out)>1) throw std::runtime_error("invalid synthesis sample");
        pcm.push_back(static_cast<float>(out));
      }
      cursor+=span;
    }
    // Reply revision identifies the accepted controls, not the first acoustically changed sample.
    std::cout<<"PCM "<<revision<<' '<<cursor-pcm.size()<<' '<<pcm.size()<<' '<<std::min(fed,controlFrames())<<'\n';
    if(!pcm.empty()) std::cout.write(reinterpret_cast<const char*>(pcm.data()),pcm.size()*sizeof(float));
    std::cout.flush();
  }
};

static std::vector<double> readSource(const char* path) {
  std::ifstream f(path,std::ios::binary|std::ios::ate);
  const auto bytes=static_cast<std::streamoff>(f.tellg());
  if(!f||bytes<static_cast<std::streamoff>(rate*sizeof(float)/2)||bytes>static_cast<std::streamoff>(maxFrames*sizeof(float))||bytes%sizeof(float))
    throw std::runtime_error("expected between 0.5 and 12 seconds of raw float32 mono PCM at 48000 Hz");
  f.seekg(0); std::vector<float> pcm(bytes/sizeof(float));
  if(!f.read(reinterpret_cast<char*>(pcm.data()),bytes)) throw std::runtime_error("source truncated");
  for(float x:pcm) if(!std::isfinite(x)||std::abs(x)>1) throw std::runtime_error("invalid input sample");
  return std::vector<double>(pcm.begin(),pcm.end());
}
int main(int argc,char** argv) {
  try {
    if(argc!=2&&argc!=3) throw std::runtime_error("usage: jwoo_world_pull_worker source.f32");
#ifdef _WIN32
    _setmode(_fileno(stdout),_O_BINARY);
#endif
    if(argc==3&&std::string(argv[2])!="--dry-mix")throw std::runtime_error("unknown mix mode");
    Worker w(readSource(argv[1]),argc==3);
    std::cout<<"READY "<<w.source.size()<<' '<<w.controlFrames()<<'\n'<<std::flush;
    // Fixed line buffer bounds memory even if a test client is malformed.
    char line[4096];
    while(std::cin.getline(line,sizeof(line))) {
      std::istringstream in(line); std::string cmd, extra; in>>cmd;
      if(cmd=="PATCH"||cmd=="CONTROL") {
        uint64_t rev; size_t frame,n;
        if(!(in>>rev>>frame>>n)) throw std::runtime_error("invalid patch header");
        w.patch(rev,frame,n,in,cmd=="CONTROL");
      } else if(cmd=="PULL") {
        size_t blocks;
        if(!(in>>blocks)||in>>extra) throw std::runtime_error("invalid pull header");
        w.pull(blocks);
      } else if(cmd=="QUIT"&&!(in>>extra)) { return 0; }
      else throw std::runtime_error("unknown command");
    }
    if(!std::cin.eof()) throw std::runtime_error("command too long");
    return 0;
  } catch(const std::exception& ex) { std::cerr<<ex.what()<<'\n';return 2; }
}

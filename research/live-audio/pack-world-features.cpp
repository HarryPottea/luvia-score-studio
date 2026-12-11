// Research executable: prepare acoustic features ONCE outside the worklet.
// Input raw float32-LE 48 kHz mono; output same-machine binary staging data.
#include "world-stream-fixture.h"
#include <array>
#include <climits>
#include <cstdint>
#include <fstream>
#include <limits>
#include <string>
int main(int argc,char** argv){
 try{
  static_assert(CHAR_BIT==8&&sizeof(float)==4&&sizeof(double)==8);
  const uint16_t endian=1;if(*reinterpret_cast<const char*>(&endian)!=1)throw std::runtime_error("little-endian host required");
  if(argc!=3||std::string(argv[1])==argv[2])throw std::runtime_error("usage: source.f32 prepared.bin");
  std::ifstream input(argv[1],std::ios::ate|std::ios::binary);
  const auto bytes=static_cast<std::streamoff>(input.tellg());
  if(!input||bytes<2*rate||bytes>4*30*rate||bytes%4)throw std::runtime_error("source bounds");
  std::vector<float> source(bytes/4);
  input.seekg(0);if(!input.read(reinterpret_cast<char*>(source.data()),bytes))throw std::runtime_error("source truncated");
  if(!std::all_of(source.begin(),source.end(),[](float x){return std::isfinite(x)&&std::abs(x)<=1;}))
    throw std::runtime_error("source amplitude");
  std::vector<double> padded(source.begin(),source.end());padded.resize(source.size()+rate/10);
  const auto prepared=prepare(padded);
  const uint32_t n=source.size(),f=prepared.f0.size(),fft=prepared.fft;
  if(fft!=4096||f!=n/480+11)throw std::runtime_error("prepared frame dimensions");
  std::ofstream output(argv[2],std::ios::binary);
  const std::array<uint32_t,8> header{0x3154574a,2,rate,n,f,fft,0,0}; // JWT1
  output.write(reinterpret_cast<const char*>(header.data()),sizeof(header));
  output.write(reinterpret_cast<const char*>(source.data()),source.size()*sizeof(float));
  // Pad to an aligned float64 boundary.
  if(n%2){const uint32_t zero=0;output.write(reinterpret_cast<const char*>(&zero),sizeof(zero));}
  const auto write=[&](const std::vector<double>& v){output.write(reinterpret_cast<const char*>(v.data()),v.size()*sizeof(double));};
  write(prepared.f0);
  // F0 stays binary64. The large prior spectral tables need only binary32
  // on disk/IPC and in memory; the current synthesis rows expand on demand.
  std::vector<float> row(fft/2+1);
  const auto writeSpectral=[&](const std::vector<std::vector<double>>& rows){
    for(const auto& v:rows){
      for(size_t i=0;i<row.size();++i){
        const double x=v[i];
        if(!std::isfinite(x)||x<0||x>1e8)throw std::runtime_error("feature amplitude");
        row[i]=static_cast<float>(x);
      }
      output.write(reinterpret_cast<const char*>(row.data()),row.size()*sizeof(float));
    }
  };
  writeSpectral(prepared.sp);writeSpectral(prepared.ap);
  if(!output)throw std::runtime_error("prepared feature write failed");
 }catch(const std::exception& e){std::cerr<<e.what()<<"\n";return 1;}
}

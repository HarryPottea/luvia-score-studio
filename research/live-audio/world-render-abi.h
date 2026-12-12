#pragma once
#include <stdint.h>
// Research C interface for one bounded mono source per handle. Prepare and
// validate before playback. Each successful render emits at most 128 samples.
// No processes, filesystem or IPC in this interface.
#ifdef __cplusplus
extern "C" {
#endif
typedef struct JwooRender JwooRender;
JwooRender* jwoo_render_create(uint32_t samples, uint32_t frames, uint32_t fft_size);
void jwoo_render_destroy(JwooRender*);
float* jwoo_render_source(JwooRender*);     // samples
double* jwoo_render_f0(JwooRender*);       // frames
float* jwoo_render_spectrum_f32(JwooRender*); // frames * (fft_size/2 + 1)
float* jwoo_render_aperiodic_f32(JwooRender*);
int jwoo_render_seal(JwooRender*);
float* jwoo_render_cents(JwooRender*);     // revision staging slice, floor(samples/480)+1 entries
float* jwoo_render_wet(JwooRender*);
float* jwoo_render_formant(JwooRender*); // semitones, [-3,3]
float* jwoo_render_gain(JwooRender*); // envelope-weighted dB, [-12,6]
int jwoo_render_edit(JwooRender*, uint32_t revision, uint32_t first, uint32_t count);
const float* jwoo_render_output(JwooRender*); // 128 entries; tail zero-filled
int jwoo_render_seek(JwooRender*, uint32_t aligned_sample); // retains committed edit revision
int jwoo_render_next(JwooRender*); // 1..128 samples, 0 EOF, -1 failed
uint32_t jwoo_render_position(JwooRender*);
uint32_t jwoo_render_fed(JwooRender*);
#ifdef __cplusplus
}
#endif

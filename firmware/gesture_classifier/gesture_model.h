// Runs the trained model. Plain C++, no TensorFlow library needed.
#pragma once
#include <math.h>
#include "model_weights.h"

// One convolution layer with ReLU. Weights are ordered [kernel][in][out].
static int convLayer(const float *in, int length, int inCh, const float *weights,
                     const float *bias, int outCh, float *out) {
  int steps = (length - KERNEL) / STRIDE + 1;
  for (int s = 0; s < steps; s++) {
    for (int o = 0; o < outCh; o++) {
      float sum = bias[o];
      for (int k = 0; k < KERNEL; k++)
        for (int c = 0; c < inCh; c++)
          sum += in[(s * STRIDE + k) * inCh + c] * weights[(k * inCh + c) * outCh + o];
      out[s * outCh + o] = sum > 0 ? sum : 0;
    }
  }
  return steps;
}

// Fills probs with one probability per label and returns the likeliest label.
static int classify(const float window[SAMPLES][CHANNELS], float probs[N_LABELS]) {
  static float scaled[SAMPLES * CHANNELS];
  static float a[(SAMPLES / STRIDE) * FILTERS1];
  static float b[(SAMPLES / STRIDE / STRIDE) * FILTERS2];

  for (int i = 0; i < SAMPLES; i++)
    for (int c = 0; c < CHANNELS; c++)
      scaled[i * CHANNELS + c] = window[i][c] / SCALE[c];

  int steps = convLayer(scaled, SAMPLES, CHANNELS, W1, B1, FILTERS1, a);
  steps = convLayer(a, steps, FILTERS1, W2, B2, FILTERS2, b);

  float strongest[FILTERS2] = {0};
  for (int s = 0; s < steps; s++)
    for (int f = 0; f < FILTERS2; f++)
      if (b[s * FILTERS2 + f] > strongest[f]) strongest[f] = b[s * FILTERS2 + f];

  int best = 0;
  for (int l = 0; l < N_LABELS; l++) {
    probs[l] = B3[l];
    for (int f = 0; f < FILTERS2; f++) probs[l] += strongest[f] * W3[f * N_LABELS + l];
    if (probs[l] > probs[best]) best = l;
  }
  float top = probs[best], total = 0;
  for (int l = 0; l < N_LABELS; l++) total += probs[l] = expf(probs[l] - top);
  for (int l = 0; l < N_LABELS; l++) probs[l] /= total;
  return best;
}

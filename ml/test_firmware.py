"""Runs the real Arduino sketch on this computer with a pretend sensor.

Feeds it continuous simulated motion and checks which gestures it reports,
through both sensor code paths, plus the recording command. No board needed.
"""
import os
import subprocess
import tempfile
from pathlib import Path

os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "3")
import keras
import numpy as np

from simulate_gestures import LABELS, RATE, SAMPLES, _glide, add_gesture, add_handling, dataset, to_sensor
from train_model import ROOT, SCALE

SKETCH = ROOT / "firmware/gesture_classifier"
GAP = 8  # seconds between gestures
FIRST_HAND = int(os.environ.get("FIRST_HAND", 100))

ARDUINO_H = r"""
#pragma once
#include <cstdio>
#include <cstdint>
#include <vector>
#include <algorithm>
using std::max; using std::min;
extern unsigned long now_us; extern int command;
inline unsigned long micros() { return now_us; }
inline void delay(int) {}
struct FakeSerial {
  void begin(int) {}
  int available() { return command != 0; }
  int read() { int c = command; command = 0; return c; }
  void print(const char *s) { printf("%s", s); }
  void print(char c) { putchar(c); }
  void print(int v) { printf("%d", v); }
  void print(double v, int d) { printf("%.*f", d, v); }
  void println(const char *s) { puts(s); }
  void println(double v, int d) { printf("%.*f\n", d, v); }
  void println() { puts(""); }
};
extern FakeSerial Serial;
extern std::vector<float> motion;
inline const float *reading() {
  size_t i = now_us / 20000 * 6;
  return &motion[i < motion.size() ? i : motion.size() - 6];
}
"""
NANO_H = r"""
#include <Arduino.h>
struct FakeIMU {
  int begin() { return 1; }
  int readAcceleration(float &x, float &y, float &z) { auto r = reading(); x = r[0]; y = r[1]; z = r[2]; return 1; }
  int readGyroscope(float &x, float &y, float &z) { auto r = reading(); x = r[3]; y = r[4]; z = r[5]; return 1; }
} IMU;
"""
WIRE_H = r"""
#include <Arduino.h>
#include <cmath>
struct FakeWire {
  uint8_t bytes[14]; int at = 0;
  void begin() {} void beginTransmission(int) {} void write(uint8_t) {}
  int endTransmission(bool = true) { return 0; }
  int requestFrom(int, int n) {
    auto r = reading();
    for (int i = 0; i < 7; i++) {
      float v = i < 3 ? r[i] * 8192 : i == 3 ? 0 : r[i - 1] * 65.5f;
      int16_t raw = (int16_t)lrintf(fmaxf(-32768, fminf(32767, v)));
      bytes[2 * i] = (uint16_t)raw >> 8; bytes[2 * i + 1] = raw & 255;
    }
    at = 0; return n;
  }
  int read() { return bytes[at++]; }
} Wire;
"""
MAIN = r"""
#include "gesture_classifier.ino"
unsigned long now_us = 0; int command = 0; FakeSerial Serial; std::vector<float> motion;
int main(int argc, char **argv) {
  FILE *f = fopen(argv[2], "rb"); float v;
  while (fread(&v, 4, 1, f) == 1) motion.push_back(v);
  size_t n = motion.size() / 6;
  if (argv[1][0] == 'm') {  // model only: probabilities for each window
    for (size_t i = 0; i < n; i += SAMPLES) {
      float p[N_LABELS]; classify((const float(*)[CHANNELS])&motion[i * 6], p);
      for (float q : p) printf("%.6f ", q);
      puts("");
    }
    return 0;
  }
  if (argv[1][0] == 'r') command = 'r';
  setup();
  for (; now_us < n * 20000; now_us += 1000) {
    if (argv[1][0] == 's' && now_us % 20000 == 0) printf("@%lu\n", now_us);
    loop();
  }
}
"""


def stream(seed, minutes=2):
    """One simulated hand: a gesture every few seconds, with handling in between."""
    rng = np.random.default_rng(seed)
    t = np.arange(int(minutes * 60 * RATE)) / RATE
    pos, tilt = np.zeros((len(t), 3)), np.zeros((len(t), 3))
    truth = []
    for start in np.arange(3, t[-1] - GAP, GAP):
        p, a = np.zeros_like(pos), np.zeros_like(tilt)
        if rng.random() < 0.25:
            add_handling(rng, t, p, a, start)  # should NOT be reported
            end = start + 1.6
        else:
            label = LABELS[1 + rng.integers(3)]
            end = add_gesture(rng, t, p, label, start)
            truth.append((start, label))
        back = _glide(t, end + 0.8, 1.5)  # the hand returns to where it began
        pos += p - np.outer(back, p[-1])
        tilt += a - np.outer(back, a[-1])
    return to_sensor(rng, t, pos, tilt), truth


def run(exe, mode, data, folder):
    path = Path(folder) / f"{mode}.bin"
    np.asarray(data, np.float32).tofile(path)
    return subprocess.run([exe, mode, path], check=True, capture_output=True, text=True).stdout.splitlines()


def main():
    with tempfile.TemporaryDirectory() as tmp:
        for name, text in {"Arduino.h": ARDUINO_H, "Arduino_LSM9DS1.h": NANO_H, "Wire.h": WIRE_H, "main.cpp": MAIN}.items():
            (Path(tmp) / name).write_text(text)
        exes = {}
        for name, imu in {"MPU6050": 1, "Nano 33": 2}.items():
            exes[name] = f"{tmp}/{name.replace(' ', '')}"
            subprocess.run(["c++", "-std=c++17", "-O2", "-Wall", f"-DIMU_TYPE={imu}", f"-I{tmp}", f"-I{SKETCH}",
                            f"{tmp}/main.cpp", "-o", exes[name]], check=True)

        x, _ = dataset(50, seed=3)
        ours = np.array([l.split() for l in run(exes["Nano 33"], "m", x, tmp)], float)
        theirs = keras.models.load_model(ROOT / "ml/model.keras").predict(x / SCALE, verbose=0)
        gap = np.abs(ours - theirs).max()
        print(f"Firmware model vs trained model: largest difference {gap:.6f}")
        assert gap < 1e-3

        hands = [stream(seed) for seed in range(FIRST_HAND, FIRST_HAND + 10)]
        for name, exe in exes.items():
            total = right = wrong = missed = false = 0
            for data, truth in hands:
                now, heard = 0, []
                for line in run(exe, "s", data, tmp):
                    if line.startswith("@"):
                        now = int(line[1:]) / 1e6
                    else:
                        heard.append((now, line.split()[0]))
                claimed = 0
                for start, label in truth:
                    hits = [l for at, l in heard if start <= at < start + GAP]
                    claimed += len(hits)
                    total += 1
                    missed += not hits
                    right += hits == [label]
                    wrong += bool(hits) and hits != [label]
                false += len(heard) - claimed
            print(f"{name}: {total} gestures: {right} right, {wrong} wrong or doubled, {missed} missed, "
                  f"{false} false alarms")
            assert right / total > 0.9 and false <= 5

            data = hands[0][0]
            out = run(exe, "r", data[:SAMPLES * 2], tmp)
            rows = np.array([l.split(",") for l in out[out.index("BEGIN") + 1:out.index("END")]], float)
            assert rows.shape == (SAMPLES, 7)
            assert np.abs(rows[:, 1:] - data[:SAMPLES]).max() < 0.02
    print("All checks passed")


if __name__ == "__main__":
    main()

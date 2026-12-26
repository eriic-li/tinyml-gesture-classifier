// Watches the motion sensor and prints each gesture it recognises.
// Also records training examples when ml/record_gestures.py asks for them.
//
// Needs a 32-bit board (Nano 33 BLE Sense, ESP32, Pico...). An Uno has too little memory.

#define IMU_MPU6050 1       // separate MPU6050 module wired to SDA/SCL, no library needed
#define IMU_NANO33_REV1 2   // Nano 33 BLE Sense, needs the Arduino_LSM9DS1 library
#define IMU_NANO33_REV2 3   // Nano 33 BLE Sense Rev2, needs the Arduino_BMI270_BMM150 library

#ifndef IMU_TYPE
#define IMU_TYPE IMU_MPU6050   // <-- change this to match your sensor
#endif

#include <Arduino.h>
#include <string.h>
#include "gesture_model.h"

const unsigned long SAMPLE_US = 20000;  // 50 samples per second
const int CHECK_EVERY = 5;              // classify every 5 samples (0.1 s)
const float MIN_CONFIDENCE = 0.90;
const int MIN_AGREE = 3;                // the same answer this many times in a row
const int STILL_SAMPLES = 50;           // after a gesture, hold still this long (1 s)
const float STILL_RANGE = 0.15;         // "still" means acceleration varies less than this (g)

// ---- Sensor: fills v with ax ay az (g) and gx gy gz (degrees/second) ----
#if IMU_TYPE == IMU_MPU6050
#include <Wire.h>
const int MPU = 0x68;

bool writeReg(int reg, int value) {
  Wire.beginTransmission(MPU);
  Wire.write((uint8_t)reg);
  Wire.write((uint8_t)value);
  return Wire.endTransmission() == 0;
}

bool startIMU() {
  Wire.begin();
  return writeReg(0x6B, 0x00)      // wake up
      && writeReg(0x1A, 0x03)      // filter out vibration above 44 Hz
      && writeReg(0x1B, 0x08)      // gyroscope range 500 degrees/second
      && writeReg(0x1C, 0x08);     // accelerometer range 4 g
}

bool readIMU(float v[CHANNELS]) {
  Wire.beginTransmission(MPU);
  Wire.write((uint8_t)0x3B);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(MPU, 14) != 14) return false;
  int16_t raw[7];                  // ax ay az temperature gx gy gz
  for (int i = 0; i < 7; i++) {
    uint8_t high = Wire.read(), low = Wire.read();
    raw[i] = (int16_t)((high << 8) | low);
  }
  for (int i = 0; i < 3; i++) {
    v[i] = raw[i] / 8192.0f;
    v[i + 3] = raw[i + 4] / 65.5f;
  }
  return true;
}
#else
#if IMU_TYPE == IMU_NANO33_REV1
#include <Arduino_LSM9DS1.h>
#else
#include <Arduino_BMI270_BMM150.h>
#endif
bool startIMU() { return IMU.begin(); }
bool readIMU(float v[CHANNELS]) {
  return IMU.readAcceleration(v[0], v[1], v[2]) && IMU.readGyroscope(v[3], v[4], v[5]);
}
#endif

// ---- Main program ----
float window[SAMPLES][CHANNELS];  // the last 2 seconds
int filled = 0;
int sinceCheck = 0;
int lastLabel = 0;
int agree = 0;
bool recording = false;
bool waitingForStill = false;
unsigned long nextSample;

void clearWindow() {
  filled = sinceCheck = agree = lastLabel = 0;
}

// True once the hand has been still for the last STILL_SAMPLES samples.
bool isStill() {
  if (filled < STILL_SAMPLES) return false;
  for (int c = 0; c < 3; c++) {
    float low = window[filled - 1][c], high = low;
    for (int i = filled - STILL_SAMPLES; i < filled; i++) {
      low = min(low, window[i][c]);
      high = max(high, window[i][c]);
    }
    if (high - low > STILL_RANGE) return false;
  }
  return true;
}

void sendRecording() {
  Serial.println("BEGIN");
  for (int i = 0; i < SAMPLES; i++) {
    Serial.print(i * 20);
    for (int c = 0; c < CHANNELS; c++) {
      Serial.print(',');
      Serial.print(window[i][c], 4);
    }
    Serial.println();
  }
  Serial.println("END");
}

void checkForGesture() {
  float probs[N_LABELS];
  int label = classify(window, probs);
  if (label == 0 || probs[label] < MIN_CONFIDENCE) {  // 0 is idle
    agree = 0;
    return;
  }
  agree = (label == lastLabel) ? agree + 1 : 1;
  lastLabel = label;
  if (agree < MIN_AGREE) return;
  Serial.print(LABELS[label]);
  Serial.print(' ');
  Serial.println(probs[label], 2);
  // The rest of this gesture, or the hand moving back, must not count as another.
  clearWindow();
  waitingForStill = true;
}

void setup() {
  Serial.begin(115200);
  while (!startIMU()) {
    Serial.println("Sensor not found. Check the wiring and IMU_TYPE.");
    delay(1000);
  }
  nextSample = micros();
}

void loop() {
  if (Serial.available() && Serial.read() == 'r') {
    recording = true;
    clearWindow();
  }
  if ((long)(micros() - nextSample) < 0) return;
  nextSample += SAMPLE_US;

  float sample[CHANNELS];
  if (!readIMU(sample)) return;
  if (filled == SAMPLES) {
    memmove(window[0], window[1], sizeof(window) - sizeof(window[0]));
    filled--;
  }
  memcpy(window[filled++], sample, sizeof(sample));

  if (waitingForStill && !recording) {
    if (isStill()) {
      // Keep only the still part, so the end of the old gesture is forgotten.
      memmove(window[0], window[filled - STILL_SAMPLES], STILL_SAMPLES * sizeof(window[0]));
      filled = STILL_SAMPLES;
      waitingForStill = false;
    }
    return;
  }
  if (filled < SAMPLES) return;

  if (recording) {
    sendRecording();
    recording = false;
    clearWindow();
    nextSample = micros();
  } else if (++sinceCheck >= CHECK_EVERY) {
    sinceCheck = 0;
    checkForGesture();
  }
}

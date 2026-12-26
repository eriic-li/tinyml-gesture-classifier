# tinyml-gesture-classifier

Recognises hand gestures (swipe left, swipe right, circle) with a microcontroller and
a motion sensor. A small neural network is trained on a computer and runs on the board.

**Status:** everything works in simulation. It has not been tried on a real board yet,
and it needs your own recordings before it can be expected to work on a real hand.

## Draw in the air

```bash
python3 draw.py
```

Opens a webcam window. Point one finger to draw, then open your hand. It works out lines, triangles,
squares, rectangles and circles from geometry, with no training data. If it doesn't know a shape,
type its name once and it will recognise it next time. Taught shapes are stored in the browser.
This is separate from the motion sensor model below. Hold Space to draw without
pointing, and press Esc to clear. Test it with `node demo/shapes.test.mjs` and `node demo/tracking.test.mjs`.

## Try it without hardware

From the project folder, run this and open <http://localhost:8000/demo/> in Chrome:

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

The page follows your hand with the camera (or your mouse), works out its acceleration and gives
that to the trained model. Video stays on your computer, but the hand tracker is downloaded from
the internet when the page loads. There is no rotation data, so it is not a full test of the real sensor.

## Set it up

You need Python 3.9+ with `numpy` and `tensorflow`, the Arduino IDE, a 32-bit board
(Nano 33 BLE Sense, ESP32, Pico...) and a motion sensor. An Arduino Uno has too little memory.

If you see `No module named 'keras'`, your `python3` is one without TensorFlow. On this Mac, use
`/usr/bin/python3` in place of `python3` in every command here.

1. Open `firmware/gesture_classifier/gesture_classifier.ino` in the Arduino IDE.
2. Set `IMU_TYPE` near the top to match your sensor, then upload.
3. Close the Serial Monitor and record at least 30 of each. Hold the board the same way every time:

   ```bash
   python3 ml/record_gestures.py idle 30
   python3 ml/record_gestures.py swipe_left 30
   python3 ml/record_gestures.py swipe_right 30
   python3 ml/record_gestures.py circle 30
   ```

4. Train on them. This writes the model into the firmware folder:

   ```bash
   python3 ml/train_model.py
   ```

5. Upload the sketch again and open the Serial Monitor at 115200 baud. Make a gesture,
   then hold still for a second before the next one.

## Files

| File | What it does |
| --- | --- |
| `ml/simulate_gestures.py` | Makes simulated gestures, used when there are no recordings |
| `ml/record_gestures.py` | Records real gestures from the board |
| `ml/train_model.py` | Trains the model and writes `model_weights.h` |
| `ml/test_firmware.py` | Runs the real sketch on your computer with a pretend sensor |
| `demo/` | Try the model with a camera or mouse |
| `ml/upload_to_edge_impulse.py` | Optional: sends your recordings to Edge Impulse |
| `ml/data/raw/` | The first simulated dataset. No longer used |

If you use Edge Impulse, choose the **Raw Data** block. Spectral features measure how strong
each frequency is and mostly ignore direction, so left and right swipes look the same.

"""Simulated hand gestures, used until real recordings exist.

The hand's path is simulated first, and the sensor readings are derived from it.
Units match the firmware: acceleration in g, rotation in degrees/second.
Axes: x = right, y = forward, z = up, with the board held flat.
"""
import numpy as np

RATE = 50       # samples per second
SAMPLES = 100   # 2 second window
LABELS = ["idle", "swipe_left", "swipe_right", "circle"]
G = 9.81


def _glide(t, start, duration):
    """Smooth 0 -> 1 move that starts and ends at rest, as a real hand does."""
    s = np.clip((t - start) / duration, 0, 1)
    return s**3 * (10 - 15 * s + 6 * s**2)


def add_gesture(rng, t, pos, label, start):
    """Add one gesture to the hand path (metres). Returns the time it ends."""
    if label == "circle":
        radius, freq = rng.uniform(0.06, 0.15), rng.uniform(0.8, 1.6)
        duration = rng.integers(1, 4) / freq
        phase = rng.uniform(0, 2 * np.pi)
        angle = phase + rng.choice([-1, 1]) * 2 * np.pi * freq * np.clip(t - start, 0, duration)
        size = radius * _glide(t, start, 0.25) * (1 - _glide(t, start + duration - 0.25, 0.25))
        pos[:, 0] += size * np.cos(angle)
        pos[:, 1] += size * np.sin(angle)
        return start + duration
    sign = -1 if label == "swipe_left" else 1
    distance, duration = rng.uniform(0.2, 0.5), rng.uniform(0.35, 0.8)
    s = _glide(t, start, duration)
    pos[:, 0] += sign * distance * s
    pos[:, 1:] += np.outer(np.sin(np.pi * s), rng.normal(0, 0.1 * distance, 2))
    end = start + duration
    if rng.random() < 0.5:  # often the hand drifts back afterwards, more slowly
        back, slow = end + rng.uniform(0.2, 0.8), rng.uniform(0.9, 1.4)
        pos[:, 0] -= sign * distance * _glide(t, back, slow)
        end = back + slow
    return end


def add_handling(rng, t, pos, tilt, start):
    """Movement that is not a gesture: slowly lifting, lowering or tilting the board."""
    move = _glide(t, start, rng.uniform(0.8, 1.6))
    pos += np.outer(move, rng.normal(0, [0.03, 0.08, 0.12]))
    tilt += np.outer(move, rng.normal(0, 12, 3))


def to_sensor(rng, t, pos, tilt):
    """Turn a hand path into what an accelerometer and gyroscope would report."""
    # Small tremor, plus the wrist turning a little as the hand moves.
    for _ in range(3):
        wave = np.sin(2 * np.pi * rng.uniform(0.3, 6) * t + rng.uniform(0, 6))
        pos = pos + np.outer(wave, rng.normal(0, 0.0002, 3))
        tilt = tilt + np.outer(wave, rng.normal(0, 0.2, 3))
    tilt = tilt + pos @ rng.normal(0, 40, (3, 3)) + rng.normal(0, [10, 10, 0])

    accel = np.gradient(np.gradient(pos, t, axis=0), t, axis=0) / G + [0, 0, 1]
    gyro = np.gradient(tilt, t, axis=0)
    roll, pitch, yaw = np.radians(tilt).T
    x, y, z = accel.T
    x, y = np.cos(yaw) * x + np.sin(yaw) * y, np.cos(yaw) * y - np.sin(yaw) * x
    x, z = np.cos(pitch) * x - np.sin(pitch) * z, np.sin(pitch) * x + np.cos(pitch) * z
    y, z = np.cos(roll) * y + np.sin(roll) * z, np.cos(roll) * z - np.sin(roll) * y

    accel = np.stack([x, y, z], 1) + rng.normal(0, 0.02, 3) + rng.normal(0, 0.01, (len(t), 3))
    gyro = gyro + rng.normal(0, 1.5, 3) + rng.normal(0, 0.5, (len(t), 3))
    return np.hstack([accel, gyro]).astype(np.float32)


def simulate(label, rng):
    """One 2 second window, shape (100, 6): ax ay az gx gy gz."""
    t = np.arange(SAMPLES) / RATE
    pos, tilt = np.zeros((SAMPLES, 3)), np.zeros((SAMPLES, 3))
    if label != "idle":
        add_gesture(rng, t, pos, label, rng.uniform(0.1, 0.9))
    elif rng.random() < 0.6:
        add_handling(rng, t, pos, tilt, rng.uniform(-0.5, 1.2))
    return to_sensor(rng, t, pos, tilt)


def dataset(per_label, seed):
    rng = np.random.default_rng(seed)
    x = np.array([simulate(label, rng) for label in LABELS for _ in range(per_label)])
    return x, np.repeat(np.arange(len(LABELS)), per_label)

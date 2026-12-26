// Turns shaky per-frame hand tracking into a steady pen.
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// One Euro filter: smooths hard when the hand is slow (hides shaking) and lightly when fast (avoids lag).
// x, y are fractions of the picture width; t is in milliseconds.
export function smoother(minCutoff = 0.8, speedup = 12) {
  let last;
  const blend = (cutoff, dt) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
  return (t, [x, y]) => {
    if (!last || t - last.t > 400) { last = { t, x, y, vx: 0, vy: 0 }; return [x, y]; }
    const dt = Math.max(t - last.t, 1) / 1000, k = blend(2, dt);
    const vx = last.vx + k * ((x - last.x) / dt - last.vx), vy = last.vy + k * ((y - last.y) / dt - last.vy);
    const a = blend(minCutoff + speedup * Math.hypot(vx, vy), dt);
    last = { t, vx, vy, x: last.x + a * (x - last.x), y: last.y + a * (y - last.y) };
    return [last.x, last.y];
  };
}

// 1 = finger straight, lower = curled. Uses 3D points, so pointing at the camera still counts.
const straightness = (hand, base) =>
  dist(hand[base], hand[base + 3]) / [0, 1, 2].reduce((sum, i) => sum + dist(hand[base + i], hand[base + i + 1]), 0);

// Index out, middle curled. Limits measured on rotated and resized hand photos.
export function isPointing(hand) {
  const index = straightness(hand, 5);
  return index > 0.85 && index - straightness(hand, 9) > 0.15;
}

const START = 120, STOP = 350, LOST = 1000, FOLDING = 80;  // milliseconds

// Ignores brief mistakes: a change only counts once it has lasted. Points seen meanwhile are kept or dropped with it.
export class Pen {
  points = [];
  drawing = false;
  pending = [];
  since = null;

  // Returns "start", "end" or undefined. point is [x, y] or null. instant skips the waiting (keyboard).
  step(t, want, point, instant = false) {
    const here = point ? [[...point, t]] : [];
    if (want === this.drawing) {
      if (want) this.points.push(...this.pending, ...here);
      this.pending = [];
      this.since = null;
      return;
    }
    this.since ??= t;
    this.pending.push(...here);
    if (!instant && t - this.since < (want ? START : point ? STOP : LOST)) return;
    // The finger curling up at the end is not part of the drawing.
    this.points = want ? this.pending : this.points.filter((p) => instant || p[2] < this.since - FOLDING);
    this.drawing = want;
    this.pending = [];
    this.since = null;
    return want ? "start" : "end";
  }

  clear() {
    this.points = [];
    this.pending = [];
    this.drawing = false;
    this.since = null;
  }
}

// The same model and detection rules as firmware/gesture_classifier, but fed by
// hand positions (metres) from a camera or mouse instead of a motion sensor.

export function parseWeights(header) {
  const m = { labels: header.match(/LABELS\[\] = \{(.*?)\}/)[1].match(/\w+/g) };
  for (const [, name, value] of header.matchAll(/#define (\w+) (\d+)/g)) m[name] = +value;
  for (const [, name, body] of header.matchAll(/float (\w+)\[\d+\] = \{(.*?)\}/g))
    m[name] = Float32Array.from(body.split(","), parseFloat);
  return m;
}

function conv(m, input, length, inCh, weights, bias, outCh) {
  const steps = Math.floor((length - m.KERNEL) / m.STRIDE) + 1;
  const out = new Float32Array(steps * outCh);
  for (let s = 0; s < steps; s++)
    for (let o = 0; o < outCh; o++) {
      let sum = bias[o];
      for (let k = 0; k < m.KERNEL; k++)
        for (let c = 0; c < inCh; c++)
          sum += input[(s * m.STRIDE + k) * inCh + c] * weights[(k * inCh + c) * outCh + o];
      out[s * outCh + o] = Math.max(0, sum);
    }
  return [out, steps];
}

export function classify(m, window) {
  const scaled = window.flatMap((row) => row.map((v, c) => v / m.SCALE[c]));
  const [a, n] = conv(m, scaled, m.SAMPLES, m.CHANNELS, m.W1, m.B1, m.FILTERS1);
  const [b] = conv(m, a, n, m.FILTERS1, m.W2, m.B2, m.FILTERS2);
  const strongest = new Array(m.FILTERS2).fill(0);
  b.forEach((v, i) => { strongest[i % m.FILTERS2] = Math.max(strongest[i % m.FILTERS2], v); });
  const scores = m.labels.map((_, l) => strongest.reduce((sum, v, f) => sum + v * m.W3[f * m.N_LABELS + l], m.B3[l]));
  const top = Math.max(...scores);
  const exps = scores.map((s) => Math.exp(s - top));
  const total = exps.reduce((x, y) => x + y);
  return exps.map((e) => e / total);
}

const TICK = 20, HALF_WINDOW = 120, LOST_AFTER = 400;       // milliseconds
const CHECK_EVERY = 5, MIN_AGREE = 3, MIN_CONFIDENCE = 0.9; // same as the sketch
const STILL_SAMPLES = 50, STILL_RANGE = 0.15;

// Acceleration at time t: fit a parabola through the nearby positions.
// Taking plain differences instead would turn tracking jitter into huge readings.
function acceleration(points, t) {
  let near = points.filter((p) => Math.abs(p.t - t) <= HALF_WINDOW);
  if (near.length < 5) near = points.filter((p) => Math.abs(p.t - t) <= 2 * HALF_WINDOW);
  if (near.length < 5) return null;
  const s = [0, 0, 0, 0, 0], x = [0, 0, 0], y = [0, 0, 0];
  for (const p of near) {
    const d = (p.t - t) / 1000;
    for (let k = 0; k < 5; k++) s[k] += d ** k;
    for (let k = 0; k < 3; k++) { x[k] += p.x * d ** k; y[k] += p.y * d ** k; }
  }
  const [s0, s1, s2, s3, s4] = s;
  const det = s0 * (s2 * s4 - s3 * s3) - s1 * (s1 * s4 - s2 * s3) + s2 * (s1 * s3 - s2 * s2);
  if (Math.abs(det) < 1e-15) return null;
  const curve = (v) => (v[0] * (s1 * s3 - s2 * s2) - v[1] * (s0 * s3 - s1 * s2) + v[2] * (s0 * s2 - s1 * s1)) / det;
  return [2 * curve(x) / 9.81, 2 * curve(y) / 9.81];
}

export class Detector {
  constructor(model) {
    this.model = model;
    this.reset();
  }

  reset() {
    this.points = [];
    this.next = null;
    this.restart();
  }

  restart() {
    this.window = [];
    this.waiting = true;  // until the hand has been still for a second
    this.sinceCheck = this.agree = this.last = 0;
  }

  get state() { return !this.points.length ? "no hand" : this.waiting ? "hold still" : "ready"; }

  // Add one hand position (x = right, y = up). Returns {label, confidence} or null.
  add(t, x, y) {
    if (this.points.length && t - this.points.at(-1).t > LOST_AFTER) this.reset();
    this.points.push({ t, x, y });
    this.points = this.points.filter((p) => t - p.t < 1000);
    this.next ??= t + HALF_WINDOW;
    let found = null;
    for (; this.next <= t - HALF_WINDOW; this.next += TICK) {
      const a = acceleration(this.points, this.next);
      if (a) found = this.sample([a[0], a[1], 1, 0, 0, 0]) ?? found;
    }
    return found;
  }

  sample(row) {
    this.window.push(row);
    if (this.window.length > this.model.SAMPLES) this.window.shift();
    if (this.waiting) {
      const recent = this.window.slice(-STILL_SAMPLES);
      const still = recent.length === STILL_SAMPLES && [0, 1].every((c) => {
        const v = recent.map((r) => r[c]);
        return Math.max(...v) - Math.min(...v) <= STILL_RANGE;
      });
      if (still) { this.window = recent; this.waiting = false; }
      return null;
    }
    if (this.window.length < this.model.SAMPLES || ++this.sinceCheck < CHECK_EVERY) return null;
    this.sinceCheck = 0;
    const probs = classify(this.model, this.window);
    const best = probs.indexOf(Math.max(...probs));
    if (best === 0 || probs[best] < MIN_CONFIDENCE) { this.agree = 0; return null; }
    this.agree = best === this.last ? this.agree + 1 : 1;
    this.last = best;
    if (this.agree < MIN_AGREE) return null;
    this.restart();
    return { label: this.model.labels[best], confidence: probs[best] };
  }
}

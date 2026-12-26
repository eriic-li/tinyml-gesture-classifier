// node demo/tracking.test.mjs
import assert from "node:assert";
import { Pen, smoother } from "./tracking.js";

let seed = 1;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const noise = () => (rand() + rand() + rand() + rand() - 2) * 1.7;
const old = () => { let l; return (t, p) => (l = l ? [(l[0] + p[0]) / 2, (l[1] + p[1]) / 2] : p); };

// Trace a circle at a given speed (picture widths per second) with tracking shake.
// lag: how far behind the finger the line is. shake: how much it wobbles, both in % of picture width.
function measure(make, speed, shake = 0.003, fps = 30) {
  const f = make(), g = make(), r = 0.12, off = [], wobble = [];
  let previous;
  for (let i = 0; i < 1500; i++) {
    const t = i * 1000 / fps, a = speed / r * t / 1000, p = [0.5 + r * Math.cos(a), 0.4 + r * Math.sin(a)];
    const n = [noise() * shake, noise() * shake];
    const out = f(t, [p[0] + n[0], p[1] + n[1]]);
    const clean = g(t, p);
    if (i < 30) continue;
    off.push(Math.hypot(clean[0] - p[0], clean[1] - p[1]));
    const e = [out[0] - clean[0], out[1] - clean[1]];
    if (previous) wobble.push(Math.hypot(e[0] - previous[0], e[1] - previous[1]));
    previous = e;
  }
  const mean = (v) => +(100 * v.reduce((a, b) => a + b) / v.length).toFixed(2);
  return { lag: mean(off), shake: mean(wobble) };
}
const table = {};
for (const speed of [0, 0.1, 0.4, 0.8, 1.5]) {
  const a = measure(old, speed), b = measure(smoother, speed);
  table[`speed ${speed}`] = { "old lag": a.lag, "new lag": b.lag, "old shake": a.shake, "new shake": b.shake };
}
console.table(table);
if (process.argv[2]) for (const m of [0.8, 1.5, 2.5]) for (const s of [6, 12, 20, 30])
  console.log(m, s, ...[0, 0.1, 0.4, 0.8, 1.5].map((v) => { const q = measure(() => smoother(m, s), v); return `${q.lag}/${q.shake}`; }));
assert(table["speed 0"]["new shake"] < table["speed 0"]["old shake"] / 2);
assert(table["speed 0.8"]["new lag"] < table["speed 0.8"]["old lag"]);

// Feed the pen a string, one character per 33 ms frame: # = pointing, . = not, x = hand lost.
const draw = (frames) => {
  const pen = new Pen(), events = [];
  [...frames].forEach((c, i) => { const e = pen.step(i * 33, c === "#", c === "x" ? null : [i, 0]); if (e) events.push(e); });
  return { pen, events };
};
const [on, off] = ["#".repeat(30), ".".repeat(20)];
assert.deepEqual(draw(off + "##" + off).events, [], "a flicker must not start a drawing");
assert.deepEqual(draw(off + on + "......" + on + off).events, ["start", "end"], "a short dropout must not split a drawing");
assert.equal(draw(on + "......" + on).pen.points.length, 66, "points during a dropout are kept");
assert.equal(draw(on + off).pen.points.length, 28, "the finger curling up is trimmed");
assert.deepEqual(draw(on + "x".repeat(20) + on).events, ["start"], "losing the hand briefly must not end a drawing");
assert.deepEqual(draw(on + "x".repeat(40)).events, ["start", "end"], "a hand that is gone ends it");
const pen = new Pen();
assert.equal(pen.step(0, true, [0, 0], true), "start");
assert.equal(pen.step(33, false, [1, 0], true), "end");
console.log("All checks passed");

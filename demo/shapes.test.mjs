// node demo/shapes.test.mjs
import assert from "node:assert";
import { normalise, recognise } from "./shapes.js";

let seed = 1;
const rand = (a, b) => a + (b - a) * ((seed = (seed * 16807) % 2147483647) / 2147483647);
const curve = (f) => Array.from({ length: 60 }, (_, i) => f(i / 59));
const poly = (...c) => c.slice(1).flatMap((b, i) => curve((t) => [c[i][0] + t * (b[0] - c[i][0]), c[i][1] + t * (b[1] - c[i][1])]));
const star = Array.from({ length: 6 }, (_, i) => [Math.sin(i * 4 * Math.PI / 5), -Math.cos(i * 4 * Math.PI / 5)]);
const shapes = {
  circle: curve((t) => [Math.cos(6.28 * t), Math.sin(6.28 * t)]),
  square: poly([0, 0], [2, 0], [2, 2], [0, 2], [0, 0]),
  rectangle: poly([0, 0], [3.4, 0], [3.4, 2], [0, 2], [0, 0]),
  triangle: poly([1, 0], [2, 1.8], [0, 1.8], [1, 0]),
  line: poly([0, 0], [2, 1]),
  star: poly(...star),
  heart: curve((t) => { const a = 6.28 * t; return [Math.sin(a) ** 3, -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 16]; }),
  zigzag: poly([0, 0], [2, 0], [0, 2], [2, 2]),
};
// A wobbly, tilted, stretched, not quite closed version, started anywhere if it is a loop.
function sloppy(name) {
  let p = shapes[name];
  if (!["line", "zigzag"].includes(name)) { const k = Math.floor(rand(0, p.length)); p = [...p.slice(k), ...p.slice(0, k)]; }
  if (rand(0, 1) < 0.5) p = [...p].reverse();
  p = p.slice(0, Math.ceil(p.length * rand(0.88, 1)));
  const a = rand(-0.2, 0.2), sx = rand(90, 110), sy = rand(90, 110), w = rand(0, 6), f = rand(3, 9);
  return p.map(([x, y], i) => [sx * (x * Math.cos(a) - y * Math.sin(a)) + w * Math.sin(i / f) + rand(-2, 2), sy * (x * Math.sin(a) + y * Math.cos(a)) + w * Math.cos(i / f) + rand(-2, 2)]);
}
const score = (name, want, learned) => Array.from({ length: 200 }, () => recognise(sloppy(name), learned) === want).filter(Boolean).length / 200;

const basics = ["circle", "square", "rectangle", "triangle", "line"], fresh = ["star", "heart", "zigzag"];
const taught = fresh.map((name) => ({ name, points: normalise(sloppy(name)) }));
const results = [
  ...basics.map((n) => [`${n}, nothing taught`, score(n, n, [])]),
  ...fresh.map((n) => [`${n} is new`, score(n, null, [])]),
  ...basics.map((n) => [`${n}, after teaching others`, score(n, n, taught)]),
  ...fresh.map((n) => [`${n} is still new, after teaching others`, score(n, null, taught.filter((t) => t.name !== n))]),
  ...fresh.map((n) => [`${n}, taught once`, score(n, n, taught)]),
];
for (const [what, share] of results) console.log(`${Math.round(share * 100)}%`.padStart(4), what);
assert(results.every(([, share]) => share >= 0.85));

// Names a drawn shape. points: [[x, y], ...]. learned: [{name, points}] taught by the user.
// A taught shape must match closely to overrule geometry, more loosely when geometry has no answer.
const N = 64, OVERRULE = 0.08, SAME = 0.18;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const pathLength = (p) => p.slice(1).reduce((sum, q, i) => sum + dist(p[i], q), 0);
const area = (p) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;

// N evenly spaced points, centred, with the longer side scaled to 1.
export function normalise(points) {
  const step = pathLength(points) / (N - 1), out = [points[0]];
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], d = dist(a, b);
    while (d && walked + d >= step * out.length && out.length < N) {
      const f = (step * out.length - walked) / d;
      out.push([a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])]);
    }
    walked += d;
  }
  while (out.length < N) out.push(points.at(-1));
  const xs = out.map((p) => p[0]), ys = out.map((p) => p[1]);
  const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const cx = xs.reduce((a, b) => a + b) / N, cy = ys.reduce((a, b) => a + b) / N;
  return out.map(([x, y]) => [(x - cx) / size, (y - cy) / size]);
}

const isClosed = (p) => dist(p[0], p[N - 1]) < 0.5;

// Average gap between two shapes, whichever way round (and, if closed, wherever) they were started.
function difference(a, b) {
  let best = Infinity;
  for (const c of [b, [...b].reverse()])
    for (let shift = 0; shift < (isClosed(a) && isClosed(b) ? N : 1); shift++)
      best = Math.min(best, a.reduce((s, p, i) => s + dist(p, c[(i + shift) % N]), 0) / N);
  return best;
}

function hull(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const h = [];
    for (const p of list) {
      while (h.length > 1) {
        const [a, b] = h.slice(-2);
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        h.pop();
      }
      h.push(p);
    }
    return h.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

// Smallest rectangle, at any angle, that fits around the shape: [short side, long side].
function boundingBox(h) {
  let best = [Infinity, Infinity];
  h.forEach((a, i) => {
    const b = h[(i + 1) % h.length], d = dist(a, b), u = [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
    const along = h.map((p) => p[0] * u[0] + p[1] * u[1]), across = h.map((p) => p[1] * u[0] - p[0] * u[1]);
    const sides = [along, across].map((v) => Math.max(...v) - Math.min(...v)).sort((x, y) => x - y);
    if (sides[0] * sides[1] < best[0] * best[1]) best = sides;
  });
  return best;
}

// A triangle always fills 1/2 of its tightest box, an ellipse 0.785 and a rectangle all of it.
function byGeometry(p) {
  if (dist(p[0], p[N - 1]) / pathLength(p) > 0.9) return "line";
  const h = hull(p), [short, long] = boundingBox(h), fill = area(h) / (short * long);
  if (!isClosed(p) || area(p) / area(h) < 0.85) return null;
  if (fill < 0.62) return "triangle";
  if (fill > 0.86) return long / short > 1.4 ? "rectangle" : "square";
  const roundness = 4 * Math.PI * area(h) / pathLength([...h, h[0]]) ** 2;
  return roundness > 0.93 ? "circle" : null;
}

// Returns the name, or null for a shape it has never seen.
export function recognise(points, learned) {
  const p = normalise(points);
  const [closest] = learned.map((l) => [difference(p, l.points), l.name]).sort((a, b) => a[0] - b[0]);
  const basic = byGeometry(p);
  return closest?.[0] < (basic ? OVERRULE : SAME) ? closest[1] : basic;
}

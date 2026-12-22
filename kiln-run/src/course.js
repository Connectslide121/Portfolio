// Builds a course from its number: the same number always gives the same course.
// Distances are metres along the path (s), lanes are -1, 0, 1.

export const LANE = 2.1; // lane width, also the length of one floor tile
export const ROOMS = 5;

export function rng(seed) {
  let a = (seed * 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const snap = (s) => Math.ceil(s / LANE) * LANE;
const ALL = [-1, 0, 1];

// Each pattern places its traps from s on and returns where it ends.
const PATTERNS = {
  hurdle(c, s) {
    c.add("bar", s, { lanes: ALL });
    c.goldArc(c.pick(ALL), s);
    return s;
  },
  hurdles(c, s) {
    const gap = c.v * 1.05;
    c.add("bar", s, { lanes: ALL });
    c.add("bar", s + gap, { lanes: ALL });
    return s + gap;
  },
  beam(c, s) {
    c.add("beam", s, { lanes: ALL });
    c.goldLine(c.pick(ALL), s - 1.5, 4);
    return s;
  },
  vases(c, s) {
    const free = c.pick(ALL);
    ALL.filter((l) => l !== free).forEach((lane) => c.add("wall", s, { lane }));
    c.goldLine(free, s - 2, 4);
    return s;
  },
  slalom(c, s) {
    let free = c.pick(ALL);
    const step = c.v * 0.8;
    for (let i = 0; i < 3; i++) {
      ALL.filter((l) => l !== free).forEach((lane) => c.add("wall", s + i * step, { lane }));
      c.goldLine(free, s + i * step - 1, 3);
      free = free === 0 ? c.pick([-1, 1]) : 0;
    }
    return s + step * 2;
  },
  choice(c, s) {
    // One lane to jump, one to slide under, one shut.
    const order = c.shuffle(ALL);
    c.add("bar", s, { lanes: [order[0]] });
    c.add("beam", s, { lanes: [order[1]] });
    c.add("wall", s, { lane: order[2] });
    return s;
  },
  gap(c, s) {
    const a = snap(s);
    c.gap(a, a + LANE * 2, ALL);
    c.goldArc(c.pick(ALL), a + LANE);
    return a + LANE * 2;
  },
  plank(c, s) {
    // The floor is gone except for one lane, then the other side.
    const a = snap(s);
    const mid = a + LANE * 5;
    const end = mid + LANE * 5;
    const first = c.pick([-1, 1]);
    c.gap(a, mid, ALL.filter((l) => l !== first));
    c.gap(mid + LANE * 2, end + LANE * 2, ALL.filter((l) => l !== 0));
    c.goldLine(first, a + 1, 5);
    c.goldLine(0, mid + LANE * 2 + 1, 5);
    return end + LANE * 2;
  },
  gapBeam(c, s) {
    const e = PATTERNS.gap(c, s);
    c.add("beam", e + c.v * 0.85, { lanes: ALL });
    return e + c.v * 0.85;
  },
  stamps(c, s) {
    const off = c.r();
    const dir = c.pick([1, 2]);
    ALL.forEach((lane, i) =>
      c.add("stamp", s, { lane, period: 2.1, phase: off + (i * dir) / 3 })
    );
    return s;
  },
  stampHall(c, s) {
    const off = c.r();
    const step = c.v * 0.7;
    for (let k = 0; k < 3; k++)
      ALL.forEach((lane, i) =>
        c.add("stamp", s + k * step, { lane, period: 2.1, phase: off + i / 3 + k * 0.31 })
      );
    return s + step * 2;
  },
  pendulum(c, s) {
    c.add("pend", s, { period: 2.4, phase: c.r() });
    return s;
  },
  pendulums(c, s) {
    const step = c.v * 0.75;
    const off = c.r();
    for (let i = 0; i < 3; i++) c.add("pend", s + i * step, { period: 2.4, phase: off + i * 0.22 });
    return s + step * 2;
  },
  spikes(c, s) {
    const off = c.r();
    for (let k = 0; k < 2; k++)
      ALL.forEach((lane) =>
        c.add("spike", s + k * c.v * 0.6, {
          lane,
          period: 1.9,
          phase: off + ((lane + k) & 1 ? 0.5 : 0),
        })
      );
    return s + c.v * 0.6;
  },
  wheel(c, s) {
    c.add("wheel", s, { period: 2.6, phase: c.r() });
    return s;
  },
  wheels(c, s) {
    const off = c.r();
    const step = c.v * 0.65;
    c.add("wheel", s, { period: 2.6, phase: off });
    c.add("wheel", s + step, { period: 2.6, phase: off + 0.5 });
    return s + step;
  },
  sweep(c, s) {
    c.add("sweep", s + 3, { period: 3.4 * c.pick([1, -1]), phase: c.r() });
    return s + 6;
  },
};

const BASICS = ["hurdle", "vases", "beam", "gap", "slalom", "choice"];
const SIGNATURE = [
  ["hurdle", "beam", "vases", "gap", "plank", "slalom"],
  ["stamps", "stamps", "stampHall"],
  ["pendulum", "pendulum", "pendulums", "gapBeam"],
  ["wheel", "sweep", "spikes", "wheels"],
  ["stampHall", "pendulums", "sweep", "spikes", "wheels", "plank", "gapBeam", "hurdles"],
];

export function makeCourse(n) {
  const r = rng(n * 7919 + 13);
  const hard = Math.min(1, (n - 1) / 9); // 0 on course 1, 1 from course 10
  const v = 11 + hard * 3;
  const hazards = [];
  const gaps = [];
  const gold = [];
  const c = {
    v,
    r,
    pick: (a) => a[Math.floor(r() * a.length)],
    shuffle: (a) =>
      a
        .map((x) => [r(), x])
        .sort((p, q) => p[0] - q[0])
        .map((p) => p[1]),
    add: (kind, s, o) => hazards.push({ kind, s, ...o }),
    gap: (a, b, lanes) => gaps.push({ a, b, lanes }),
    goldLine: (lane, s, count) => {
      for (let i = 0; i < count; i++) gold.push({ lane, s: s + i * 1.3, y: 0.75 });
    },
    goldArc: (lane, s) => {
      for (let i = -2; i <= 2; i++) gold.push({ lane, s: s + i * 1.3, y: 2.3 - i * i * 0.28 });
    },
  };

  const gates = [0];
  let s = 0;
  for (let room = 0; room < ROOMS; room++) {
    const start = s;
    const roomLength = v * (12.5 + hard * 3);
    s += v * 1.7;
    let last = "";
    let i = 0;
    while (s < start + roomLength) {
      let name;
      // The first room of the first course teaches the basic moves in order.
      if (n === 1 && room === 0 && i < 4) name = ["vases", "hurdle", "beam", "gap"][i];
      else if (i === 0) name = SIGNATURE[room][0];
      else
        do {
          const useOwn = r() < (room === 4 ? 0.75 : 0.62);
          name = c.pick(useOwn ? SIGNATURE[room] : BASICS);
        } while (name === last);
      last = name;
      i++;
      s = PATTERNS[name](c, s) + v * (1.35 - hard * 0.3 - room * 0.04);
    }
    s = snap(s + 3);
    gates.push(s);
  }
  hazards.sort((a, b) => a.s - b.s);
  hazards.forEach((h, i) => (h.id = i));
  return { n, v, hazards, gaps, gold, gates, length: s };
}

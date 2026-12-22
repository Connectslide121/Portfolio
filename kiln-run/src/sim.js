// The rules of the game, with no drawing in them. Every trap is a pure function
// of time, so a room replays the same way after each break and a bot can search it.

import { LANE } from "./course.js";

export const DT = 1 / 120;
export const FIRE_MAX = 14; // furthest the fire falls behind
const GRAVITY = 34;
const JUMP = 11.6;
const SLIDE_TIME = 0.62;
const BRAKE = 0.35;
const FIRE_SPEED = 0.82;
const RADIUS = 0.3;

const frac = (x) => x - Math.floor(x);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ---- where each moving trap is at time t ----
export const STAMP_UP = 3.3;
export function stampY(h, t) {
  const u = frac(t / h.period + h.phase);
  if (u < 0.5) return STAMP_UP;
  if (u < 0.57) return STAMP_UP * (1 - ((u - 0.5) / 0.07) ** 2);
  if (u < 0.76) return 0;
  const k = (u - 0.76) / 0.24;
  return STAMP_UP * k * k * (3 - 2 * k);
}
export const stampWarn = (h, t) => {
  const u = frac(t / h.period + h.phase);
  return u > 0.32 && u < 0.5 ? (u - 0.32) / 0.18 : 0;
};
export const PEND = { pivot: 6.5, arm: 5.35, r: 0.78 };
export const pendAngle = (h, t) => 0.62 * Math.sin((t / h.period + h.phase) * Math.PI * 2);
export const WHEEL_R = 0.72;
export const wheelX = (h, t) => 2.35 * Math.sin((t / h.period + h.phase) * Math.PI * 2);
export function spikeY(h, t) {
  // 0 = hidden, 1 = fully out
  const u = frac(t / h.period + h.phase);
  if (u < 0.5) return u > 0.36 ? 0.12 : 0;
  if (u < 0.55) return (u - 0.5) / 0.05;
  if (u < 0.85) return 1;
  return Math.max(0, 1 - (u - 0.85) / 0.1);
}
export const SWEEP_R = 3.1;
export const sweepAngle = (h, t) => (t / h.period + h.phase) * Math.PI * 2;

// ---- does a trap touch the runner? ----
function hits(h, S) {
  const ds = S.s - h.s;
  if (Math.abs(ds) > 4) return false;
  const top = S.y + (S.slide > 0 ? 0.72 : 1.35);
  const inLane = (lane, half) => Math.abs(S.x - lane * LANE) < half + RADIUS;
  switch (h.kind) {
    case "bar":
      return Math.abs(ds) < 0.45 && S.y < 0.7 && h.lanes.some((l) => inLane(l, 0.75));
    case "beam":
      return Math.abs(ds) < 0.45 && top > 1.05 && h.lanes.some((l) => inLane(l, 0.75));
    case "wall":
      return Math.abs(ds) < 0.8 && S.y < 2.1 && inLane(h.lane, 0.62);
    case "stamp":
      return Math.abs(ds) < 0.85 && inLane(h.lane, 0.72) && stampY(h, S.t) < top - 0.05;
    case "spike":
      return Math.abs(ds) < 0.85 && inLane(h.lane, 0.65) && S.y < spikeY(h, S.t) * 0.85 - 0.15;
    case "pend": {
      if (Math.abs(ds) > 0.75) return false;
      const a = pendAngle(h, S.t);
      const bx = Math.sin(a) * PEND.arm;
      const by = PEND.pivot - Math.cos(a) * PEND.arm;
      const dy = by - clamp(by, S.y + RADIUS, top - RADIUS);
      return Math.hypot(S.x - bx, dy) < PEND.r + RADIUS - 0.08;
    }
    case "wheel": {
      if (Math.abs(ds) > 0.5) return false;
      const dy = WHEEL_R - clamp(WHEEL_R, S.y + RADIUS, top);
      return Math.hypot(S.x - wheelX(h, S.t), dy) < WHEEL_R + RADIUS - 0.1;
    }
    case "sweep": {
      const r = Math.hypot(S.x, ds);
      if (r < 0.45 + RADIUS && S.y < 1.5) return true;
      if (r > SWEEP_R || S.y > 0.6) return false;
      const a = sweepAngle(h, S.t);
      return Math.abs(S.x * Math.sin(a) - ds * Math.cos(a)) < 0.12 + RADIUS * 0.8;
    }
    default:
      return false;
  }
}

export function spawn(C, gate, t) {
  return {
    t,
    s: C.gates[gate] + 0.5,
    x: 0,
    lane: 0,
    y: 0,
    vy: 0,
    v: 0,
    slide: 0,
    brake: false,
    fire: C.gates[gate] + 0.5 - FIRE_MAX,
    jumpBuf: 0,
    slideBuf: 0,
    falling: false,
    safe: 0, // seconds left during which traps can't break the runner
  };
}

export function hasFloor(C, s, x, grace = 0.25) {
  const lane = clamp(Math.round(x / LANE), -1, 1);
  for (const g of C.gaps)
    if (s > g.a + grace && s < g.b - grace && g.lanes.includes(lane)) return false;
  return true;
}

export function act(S, action) {
  if (S.falling) return;
  if (action === "L") S.lane = Math.max(-1, S.lane - 1);
  else if (action === "R") S.lane = Math.min(1, S.lane + 1);
  else if (action === "J") S.jumpBuf = 0.16;
  else if (action === "D") S.slideBuf = 0.2;
}

// Advances one tick. Returns null, or what broke the runner:
// { cause: "trap" | "fall" | "fire", hazard }
export function step(S, C, broken) {
  S.t += DT;
  const grounded = S.y <= 0 && !S.falling;

  const target = C.v * (S.brake && grounded ? BRAKE : 1);
  S.v += (target - S.v) * Math.min(1, DT * (S.brake ? 14 : 7));
  S.s += S.v * DT;

  const dx = S.lane * LANE - S.x;
  const move = C.v * 1.25 * DT;
  S.x += clamp(dx, -move, move);

  S.jumpBuf -= DT;
  S.slideBuf -= DT;
  if (S.slide > 0) S.slide -= DT;
  if (S.safe > 0) S.safe -= DT;

  if (grounded) {
    if (!hasFloor(C, S.s, S.x)) {
      S.falling = true;
      S.vy = -2;
    } else if (S.jumpBuf > 0) {
      S.vy = JUMP;
      S.jumpBuf = 0;
      S.slide = 0;
    } else if (S.slideBuf > 0) {
      S.slide = SLIDE_TIME;
      S.slideBuf = 0;
    }
  } else if (S.slideBuf > 0 && !S.falling) {
    S.vy = Math.min(S.vy, -16); // swipe down in the air: drop
  }

  if (!grounded || S.vy > 0) {
    S.vy -= GRAVITY * DT;
    S.y += S.vy * DT;
    if (S.y <= 0 && !S.falling) {
      if (hasFloor(C, S.s, S.x)) {
        S.y = 0;
        S.vy = 0;
      } else S.falling = true;
    }
    if (S.y < -2.2) return { cause: "fall" };
  }

  S.fire = Math.max(S.fire + C.v * FIRE_SPEED * DT, S.s - FIRE_MAX);
  if (S.fire > S.s - 1) return { cause: "fire" };

  if (S.safe <= 0)
    for (const h of C.hazards) {
      if (h.s < S.s - 5) continue;
      if (h.s > S.s + 5) break;
      if (!(broken && broken.has(h.id)) && hits(h, S)) return { cause: "trap", hazard: h };
    }
  return null;
}

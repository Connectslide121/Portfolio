// Plays the game by looking ahead: tries moves in short holds until it finds a
// line that survives. Proves courses can be finished and drives "Watch a run".

import { act, step, DT } from "./sim.js";

const HOLD = 0.15;
const TICKS = Math.round(HOLD / DT);
const DEPTH = 14; // about two seconds ahead
const MOVES = [null, "L", "R", "J", "D", "B"];

function tryMove(S, C, m) {
  const n = { ...S, brake: m === "B" };
  if (m && m !== "B") act(n, m);
  for (let i = 0; i < TICKS; i++) if (step(n, C)) return null;
  return n;
}

// Returns the next move: null, "L", "R", "J", "D", "B" (brake), or undefined if none survives.
export function think(S, C) {
  const dead = new Set();
  let budget = 6000;
  const search = (st, d) => {
    if (d === 0 || st.s >= C.length) return true;
    const key = `${d}|${st.lane}|${st.x.toFixed(1)}|${st.y.toFixed(1)}|${st.vy.toFixed(0)}|${st.s.toFixed(1)}|${st.slide.toFixed(1)}`;
    if (dead.has(key) || budget-- < 0) return false;
    for (const m of MOVES) {
      const n = tryMove(st, C, m);
      if (n && search(n, d - 1)) return true;
    }
    dead.add(key);
    return false;
  };
  for (const m of MOVES) {
    const n = tryMove(S, C, m);
    if (n && search(n, DEPTH)) return m;
  }
  return undefined;
}

export const BOT_TICKS = TICKS;

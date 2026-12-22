// npm test: the bot must finish every room of the first 20 courses, starting
// from each gate the way a player does after a break.
import test from "node:test";
import assert from "node:assert/strict";
import { makeCourse, ROOMS } from "../src/course.js";
import { act, spawn, step } from "../src/sim.js";
import { BOT_TICKS, think } from "../src/bot.js";

function play(C, S, until) {
  while (S.s < until) {
    const m = think(S, C);
    S.brake = m === "B";
    if (m && m !== "B") act(S, m);
    for (let i = 0; i < BOT_TICKS && S.s < until; i++) {
      const hit = step(S, C);
      if (hit) return { ...hit, s: S.s };
    }
  }
  return null;
}

for (let n = 1; n <= 20; n++)
  test(`course ${n} can be finished`, () => {
    const C = makeCourse(n);
    let t = 0;
    for (let room = 0; room < ROOMS; room++) {
      const S = spawn(C, room, t);
      const hit = play(C, S, C.gates[room + 1]);
      assert.equal(hit, null, `room ${room + 1}: ${JSON.stringify(hit)}`);
      t = S.t;
    }
  });

test("standing still is not an option: a runner who does nothing breaks", () => {
  const C = makeCourse(1);
  const S = spawn(C, 0, 0);
  let hit = null;
  while (!hit && S.s < C.length) hit = step(S, C);
  assert.ok(hit);
});

test("the fire catches a runner who only brakes", () => {
  const C = { ...makeCourse(1), hazards: [], gaps: [] };
  const S = spawn(C, 0, 0);
  S.brake = true;
  let hit = null;
  while (!hit && S.t < 10) hit = step(S, C);
  assert.equal(hit?.cause, "fire");
});

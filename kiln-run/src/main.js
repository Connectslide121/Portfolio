import { LANE, ROOMS, makeCourse } from "./course.js";
import { DT, act, spawn, stampY, step } from "./sim.js";
import { BOT_TICKS, think } from "./bot.js";
import { makeWorld } from "./world.js";
import { makeAudio } from "./audio.js";

const GOLD_FOR_SHELL = 25;
const $ = (id) => document.getElementById(id);

// ---- what is remembered between visits ----
const KEY = "crackpot";
const save = { course: 1, unlocked: 1, seams: 0, best: {}, seen: {}, muted: false };
try {
  Object.assign(save, JSON.parse(localStorage.getItem(KEY)) || {});
} catch {}
const store = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {}
};

let world;
try {
  world = makeWorld($("stage"));
} catch {
  $("nogl").hidden = false;
  throw new Error("WebGL is not available");
}
const audio = makeAudio();
audio.setMuted(save.muted);
const buzz = (p) => navigator.vibrate && navigator.vibrate(p);

// ---- run state ----
let C, S;
let mode = "title"; // title | run | broken | done | paused
let watching = false; // the bot is playing
let gate = 0;
let gateTime = 0;
let breaks = 0;
let clock = 0; // time on the course, breaks included
let goldTaken = new Set();
let goldFill = 0;
let shield = false;
let smashed = new Set();
let brokenFor = 0;
let time = 0;
let steps = 0;
let botTicks = 0;
let build = 1;

function loadCourse(n) {
  C = makeCourse(n);
  world.load(C);
  reset();
}

function reset() {
  gate = 0;
  gateTime = 0;
  breaks = 0;
  clock = 0;
  goldTaken = new Set();
  goldFill = 0;
  shield = false;
  smashed = new Set();
  S = spawn(C, 0, 0);
  world.snapTo(0);
  ink(0);
  audio.setRoom(0);
  hud();
}

// ---- heads-up display ----
const marks = $("marks");
for (let i = 1; i < ROOMS; i++) marks.append(document.createElement("i"));
function ink(room) {
  document.documentElement.style.setProperty("--ink", world.ink(room));
  document.documentElement.classList.toggle("night", room === ROOMS - 1);
}
function hud() {
  $("breaks").textContent = breaks;
  $("breaksWord").textContent = breaks === 1 ? "break" : "breaks";
  $("shell").style.setProperty("--fill", shield ? 1 : goldFill / GOLD_FOR_SHELL);
  $("shell").classList.toggle("on", shield);
  $("shellText").textContent = shield ? "Gold shell on" : `${goldFill} / ${GOLD_FOR_SHELL}`;
}
function show(panel) {
  ["title", "done", "pause"].forEach((id) => ($(id).hidden = id !== panel));
  $("hud").hidden = panel === "title" || panel === "done";
}
let callTimer = 0;
function call(text, seconds = 1.1) {
  $("call").textContent = text;
  $("call").classList.add("on");
  callTimer = seconds;
}
const clockText = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;

function titleScreen() {
  mode = "title";
  watching = false;
  reset();
  audio.play(false);
  $("courseName").textContent = `Course ${save.course}`;
  const best = save.best[save.course];
  $("courseBest").textContent = best ? `Best: ${plural(best.breaks)}, ${clockText(best.time)}` : "Not finished yet";
  $("prev").disabled = save.course <= 1;
  $("next").disabled = save.course >= save.unlocked;
  $("nextWhy").textContent = save.course >= save.unlocked ? `Finish course ${save.course} to open course ${save.course + 1}` : "";
  world.setSeams(save.seams);
  show("title");
}
const plural = (n) => (n === 0 ? "no breaks" : n === 1 ? "1 break" : `${n} breaks`);

function start(watch) {
  audio.unlock();
  audio.play(true);
  watching = watch;
  botTicks = 0;
  reset();
  mode = "run";
  show("hud");
  $("watching").hidden = !watch;
  call(watch ? "Watch" : "Run", 0.9);
}

function pause(on) {
  if (on && (mode === "run" || mode === "broken")) {
    mode = "paused";
    S.brake = false;
    show("pause");
    audio.play(false);
  } else if (!on && mode === "paused") {
    mode = brokenFor > 0 ? "broken" : "run";
    show("hud");
    audio.unlock();
    audio.play(true);
  }
}

// ---- hints: shown until each move has been needed twice ----
const HINTS = {
  bar: "Swipe up to jump",
  beam: "Swipe down to slide",
  wall: "Swipe sideways to dodge",
  gap: "Jump the gap",
  stamp: "Hold to slow down, then go",
  pend: "Hold to slow down, then go",
  spike: "Wait for the spikes, or jump",
  wheel: "Dodge or jump the wheel",
  sweep: "Jump the arm",
};
let hinted = -1;
function hints() {
  if (watching) return;
  const near = (s) => s - S.s > C.v * 0.5 && s - S.s < C.v * 1.45;
  const h = C.hazards.find((x) => near(x.s));
  const g = C.gaps.find((x) => near(x.a) && x.lanes.length === 3);
  const kind = h ? h.kind : g ? "gap" : null;
  const at = h ? h.s : g ? g.a : -1;
  if (!kind || at === hinted || (save.seen[kind] || 0) >= 2) return;
  hinted = at;
  save.seen[kind] = (save.seen[kind] || 0) + 1;
  store();
  call(HINTS[kind], 1.5);
}

// ---- moves ----
function move(a) {
  if (mode !== "run" || watching) return;
  doMove(a);
}
function doMove(a) {
  act(S, a);
  if (a === "J") {
    if (S.y <= 0) audio.jump();
  } else if (a === "D") audio.slide();
  else audio.swipe();
}

const SWIPE = 22;
const HOLD_MS = 150;
let finger = null;
const stage = $("stage");
stage.addEventListener("pointerdown", (e) => {
  audio.unlock();
  if (finger) return;
  finger = { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now(), swiped: false };
  try {
    stage.setPointerCapture(e.pointerId);
  } catch {}
});
stage.addEventListener("pointermove", (e) => {
  if (!finger || e.pointerId !== finger.id) return;
  const dx = e.clientX - finger.x;
  const dy = e.clientY - finger.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE) return;
  // Each swipe counts from where the last one ended, so moves chain without lifting.
  const dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? "L" : "R") : dy < 0 ? "J" : "D";
  const same = finger.swiped === dir && performance.now() - finger.at < 170;
  if (!same) {
    move(dir);
    finger.at = performance.now();
    finger.swiped = dir;
  }
  finger.x = e.clientX;
  finger.y = e.clientY;
});
const lift = (e) => {
  if (!finger || e.pointerId !== finger.id) return;
  if (!finger.swiped && performance.now() - finger.at < HOLD_MS) move("J"); // a tap jumps too
  finger = null;
};
stage.addEventListener("pointerup", lift);
stage.addEventListener("pointercancel", () => (finger = null));

const held = new Set();
const KEYS = { ArrowLeft: "L", a: "L", ArrowRight: "R", d: "R", ArrowUp: "J", w: "J", " ": "J", ArrowDown: "D", s: "D" };
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") return pause(mode !== "paused");
  if (mode !== "run") return;
  held.add(e.key);
  const m = KEYS[e.key];
  if (m) {
    e.preventDefault();
    if (!e.repeat) move(m);
  }
});
window.addEventListener("keyup", (e) => held.delete(e.key));
window.addEventListener("blur", () => held.clear());

const braking = () =>
  held.has("Shift") || (finger !== null && performance.now() - finger.at > (finger.swiped ? 260 : HOLD_MS));

// ---- what happens ----
function hit({ cause, hazard }) {
  if (cause === "trap" && shield) {
    // The gold shell takes the blow and the trap breaks instead.
    shield = false;
    goldFill = 0;
    S.safe = 1.2;
    smashed.add(hazard.id);
    world.shatter((hazard.lane ?? S.lane) * LANE, 0.6, hazard.s, 5, 34, "red");
    world.shake(0.5);
    audio.shatter();
    buzz(40);
    call("Shell broken");
    hud();
    return;
  }
  breaks++;
  if (!watching) {
    save.seams++;
    store();
  }
  goldFill = 0;
  shield = false;
  mode = "broken";
  brokenFor = 0.95;
  if (cause === "fall") audio.fall();
  else {
    world.shatter(S.x, Math.max(0, S.y), S.s, cause === "fire" ? 14 : 4);
    audio.shatter();
    if (cause === "fire") audio.fire();
  }
  world.shake(cause === "fall" ? 0.2 : 0.7);
  buzz([30, 40, 60]);
  call(cause === "fire" ? "The fire caught you" : cause === "fall" ? "Lost at sea" : "Cracked", 0.9);
  hud();
}

function mend() {
  S = spawn(C, gate, gateTime);
  smashed = new Set();
  mode = "run";
  build = 0;
  finger = null; // a finger still down from before the break shouldn't brake
  world.setSeams(save.seams);
}

function passGate() {
  gate++;
  gateTime = S.t;
  audio.setRoom(Math.min(gate, ROOMS - 1));
  if (gate === ROOMS) return finish();
  ink(gate);
  audio.gate();
  buzz(20);
  call(`Room ${gate + 1} of ${ROOMS}`, 1.3);
}

function finish() {
  mode = "done";
  audio.play(false);
  audio.finish();
  world.shatter(0, 1.6, S.s + 5, 2, 40);
  const n = save.course;
  const old = save.best[n];
  const better = !old || breaks < old.breaks || (breaks === old.breaks && clock < old.time);
  if (!watching) {
    save.unlocked = Math.max(save.unlocked, n + 1);
    if (better) save.best[n] = { breaks, time: clock };
    store();
  }
  $("doneTitle").textContent = watching ? "That's the way through" : breaks === 0 ? "Not a scratch" : "You made it";
  $("doneBreaks").textContent = breaks;
  $("doneTime").textContent = clockText(clock);
  $("doneGold").textContent = `${goldTaken.size} / ${C.gold.length}`;
  $("doneNote").textContent = watching
    ? "Now run it yourself."
    : better && old
      ? "New best on this course."
      : breaks
        ? "Every seam of gold on the pot is a break you came back from."
        : "";
  $("onward").textContent = watching ? "Run it" : `Run course ${n + 1}`;
  $("again").textContent = watching ? "Watch again" : "Same course";
  show("done");
}

// ---- one tick of the rules ----
let thudAt = new Map();
function tick() {
  if (watching) {
    if (botTicks-- <= 0) {
      botTicks = BOT_TICKS - 1;
      const m = think(S, C);
      S.brake = m === "B";
      if (m && m !== "B") doMove(m);
    }
  } else S.brake = braking();

  const air = S.y > 0;
  const result = step(S, C, smashed);
  clock += DT;
  if (air && S.y <= 0 && !S.falling) audio.land();
  if (result) return hit(result);

  C.gold.forEach((g, k) => {
    if (Math.abs(g.s - S.s) > 0.7 || goldTaken.has(k)) return;
    if (Math.abs(g.lane * LANE - S.x) > 0.9 || Math.abs(g.y - S.y - 0.6) > 1) return;
    goldTaken.add(k);
    audio.gold();
    if (!shield && ++goldFill >= GOLD_FOR_SHELL) {
      shield = true;
      audio.shield();
      call("Gold shell: takes one hit", 1.4);
    }
    hud();
  });
  if (S.s >= C.gates[gate + 1]) passGate();
}

function thuds() {
  for (const h of C.hazards) {
    if (h.kind !== "stamp" || h.s < S.s - 2 || h.s > S.s + 26) continue;
    const down = stampY(h, S.t) === 0;
    if (down && !thudAt.get(h.id)) audio.thud(0.7 * (1 - (h.s - S.s) / 30));
    thudAt.set(h.id, down);
  }
}

// ---- frame loop ----
let last = 0;
let lag = 0;
let slow = 0;
function frame(nowMs) {
  requestAnimationFrame(frame);
  const raw = (nowMs - last) / 1000;
  last = nowMs;
  const dt = Math.min(0.05, Math.max(0, raw));
  if (mode === "paused") return;
  time += dt;

  // A run of slow frames lowers the resolution, once per run of them.
  slow = raw > 0.024 && raw < 0.2 ? slow + 1 : Math.max(0, slow - 0.5);
  if (slow > 45) {
    slow = 0;
    world.lighten();
  }

  if (mode === "run") {
    lag += dt;
    while (lag >= DT && mode === "run") {
      tick();
      lag -= DT;
    }
    hints();
    thuds();
  } else if (mode === "broken") {
    clock += dt;
    S.t += dt;
    brokenFor -= dt;
    if (brokenFor <= 0) mend();
  } else if (mode === "done") {
    S.t += dt;
    S.v *= Math.exp(-dt * 2);
    S.s += S.v * dt;
    S.y = Math.max(0, S.y - dt * 6);
  } else S.t += dt;

  if (callTimer > 0 && (callTimer -= dt) <= 0) $("call").classList.remove("on");
  build = Math.min(1, build + dt * 5);
  audio.music();

  const n = world.draw(
    S,
    {
      time,
      mode,
      room: Math.min(gate, ROOMS - 1),
      gold: goldTaken,
      broken: smashed,
      visible: mode !== "broken",
      build: Math.max(0.01, build),
      shield,
    },
    dt
  );
  if (mode === "run" && n !== steps && S.y <= 0 && S.slide <= 0) audio.step(n);
  steps = n;

  $("bar").style.transform = `scaleX(${Math.min(1, S.s / C.length)})`;
  const heat = mode === "title" || mode === "done" ? 0 : Math.max(0, 1 - (S.s - S.fire - 1) / 12);
  $("heat").style.opacity = heat.toFixed(2);
}

// ---- buttons ----
const press = (id, fn) => $(id).addEventListener("click", fn);
press("run", () => start(false));
press("watch", () => start(true));
press("prev", () => pickCourse(save.course - 1));
press("next", () => pickCourse(save.course + 1));
press("onward", () => {
  if (!watching) pickCourse(save.course + 1);
  start(false);
});
press("again", () => start(watching));
press("home", titleScreen);
press("pauseBtn", () => pause(true));
press("resume", () => pause(false));
press("restart", () => {
  brokenFor = 0;
  start(watching);
});
press("quit", () => {
  brokenFor = 0;
  titleScreen();
});
document.querySelectorAll(".sound").forEach((b) =>
  b.addEventListener("click", () => {
    save.muted = !save.muted;
    store();
    audio.setMuted(save.muted);
    soundLabel();
  })
);
const soundLabel = () => document.querySelectorAll(".sound").forEach((b) => (b.textContent = save.muted ? "Sound is off" : "Sound is on"));
soundLabel();

function pickCourse(n) {
  save.course = Math.max(1, n);
  store();
  loadCourse(save.course);
  if (mode === "title") titleScreen();
}

window.addEventListener("resize", world.resize);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    pause(true);
    audio.suspend();
  }
});
document.addEventListener("contextmenu", (e) => e.preventDefault());

loadCourse(save.course);
titleScreen();
requestAnimationFrame(frame);

// For checking the game from outside: jump to a room, read the state.
window.crackpot = {
  state: () => ({ mode, s: S.s, x: S.x, y: S.y, slide: S.slide, gold: goldFill, shield, t: S.t, gate, breaks, length: C.length, clock, ...world.info() }),
  skipTo(room) {
    gate = room;
    gateTime = S.t;
    S = spawn(C, room, S.t);
    world.snapTo(room);
    ink(room);
    audio.setRoom(room);
  },
};

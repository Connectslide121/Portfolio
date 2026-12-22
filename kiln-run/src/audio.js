// All sound is synthesised: porcelain rings, thuds and a small plucked tune.
const SCALE = [0, 2, 5, 7, 9, 12, 14, 17, 19, 21, 24]; // pentatonic
const ROOT = [0, 0, -2, 3, -5]; // per room
const BEAT = 60 / 138 / 2;

export function makeAudio() {
  let ctx = null;
  let out = null;
  let musicOut = null;
  let noise = null;
  let muted = false;
  let playing = false;
  let next = 0;
  let beat = 0;
  let room = 0;
  let ladder = 0;
  let ladderAt = 0;

  function unlock() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      out = ctx.createGain();
      const limit = ctx.createDynamicsCompressor();
      out.connect(limit).connect(ctx.destination);
      out.gain.value = muted ? 0 : 0.8;
      musicOut = ctx.createGain();
      musicOut.gain.value = 0.5;
      musicOut.connect(out);
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === "suspended") ctx.resume();
  }

  const hz = (semi) => 293.66 * 2 ** (semi / 12);

  function tone(freq, { at = 0, len = 0.3, vol = 0.2, type = "sine", to, dest = out } = {}) {
    if (!ctx) return;
    const t = Math.max(ctx.currentTime, at || ctx.currentTime);
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + len + 0.02);
  }

  function hiss({ at = 0, len = 0.1, vol = 0.2, freq = 3000, q = 0.8, type = "bandpass", dest = out } = {}) {
    if (!ctx) return;
    const t = Math.max(ctx.currentTime, at || ctx.currentTime);
    const n = ctx.createBufferSource();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    n.buffer = noise;
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    n.connect(f).connect(g).connect(dest);
    n.start(t, Math.random() * 0.5, len + 0.02);
  }

  // Porcelain rings with partials that are not in tune with each other.
  const ring = (f, vol, len) => [1, 2.76, 5.4].filter((m) => f * m < 16000).forEach((m, i) => tone(f * m, { vol: vol / (i * 1.6 + 1), len: len / (i + 1) }));

  function music() {
    if (!ctx || !playing) return;
    if (next < ctx.currentTime) next = ctx.currentTime + 0.05;
    while (next < ctx.currentTime + 0.15) {
      const b = beat % 32;
      const base = ROOT[room];
      const bar = Math.floor(b / 8);
      const line = [0, 3, 5, 3, 7, 5, 3, 2, 0, 3, 5, 7, 8, 7, 5, 3, 1, 4, 6, 4, 8, 6, 4, 3, 2, 4, 5, 7, 5, 4, 2, 1];
      if (b % 2 === 0 || (room > 1 && b % 8 > 4)) {
        const f = hz(SCALE[line[b]] + base);
        tone(f, { at: next, len: 0.34, vol: 0.13, type: "triangle", dest: musicOut });
        tone(f * 2.01, { at: next, len: 0.12, vol: 0.05, dest: musicOut });
      }
      if (b % 8 === 0) tone(hz([0, 0, -5, -3][bar] + base - 24), { at: next, len: 0.6, vol: 0.3, type: "triangle", dest: musicOut });
      if (b % 4 === 0) tone(120, { at: next, len: 0.13, vol: 0.34, to: 45, dest: musicOut });
      if (b % 4 === 2) hiss({ at: next, len: 0.05, vol: 0.15, freq: 1900, q: 5, dest: musicOut });
      if (room > 0 && b % 2) hiss({ at: next, len: 0.03, vol: 0.06, freq: 7500, type: "highpass", dest: musicOut });
      next += BEAT;
      beat++;
    }
  }

  return {
    unlock,
    music,
    play(on) {
      playing = on;
    },
    setRoom(r) {
      room = r;
    },
    setMuted(m) {
      muted = m;
      if (out) out.gain.value = m ? 0 : 0.8;
    },
    suspend: () => ctx && ctx.suspend(),
    step: (i) => hiss({ len: 0.035, vol: 0.09, freq: i & 1 ? 2300 : 2700, q: 4 }),
    jump: () => tone(420, { to: 880, len: 0.16, vol: 0.14, type: "triangle" }),
    land: () => ring(1150, 0.07, 0.15),
    swipe: () => hiss({ len: 0.1, vol: 0.12, freq: 1300, q: 1 }),
    slide: () => hiss({ len: 0.35, vol: 0.16, freq: 700, q: 1 }),
    gold() {
      const t = performance.now();
      ladder = t - ladderAt < 700 ? Math.min(ladder + 1, SCALE.length - 1) : 0;
      ladderAt = t;
      tone(hz(SCALE[ladder] + 12), { len: 0.3, vol: 0.13 });
      tone(hz(SCALE[ladder] + 24), { len: 0.16, vol: 0.06 });
    },
    shield: () => [0, 4, 7, 9].forEach((k, i) => setTimeout(() => tone(hz(SCALE[k] + 12), { len: 0.6, vol: 0.14 }), i * 70)),
    gate: () => [0, 2, 4, 5].forEach((k, i) => setTimeout(() => ring(hz(SCALE[k] + ROOT[room]), 0.13, 0.8), i * 90)),
    thud(vol) {
      tone(95, { to: 38, len: 0.2, vol: 0.5 * vol });
      hiss({ len: 0.08, vol: 0.2 * vol, freq: 500 });
    },
    shatter() {
      hiss({ len: 0.22, vol: 0.55, freq: 4200, type: "highpass" });
      for (let i = 0; i < 9; i++) setTimeout(() => ring(1500 + Math.random() * 3200, 0.11, 0.22), i * i * 9 + Math.random() * 40);
    },
    fall: () => tone(620, { to: 90, len: 0.5, vol: 0.18, type: "triangle" }),
    fire() {
      hiss({ len: 0.6, vol: 0.4, freq: 600, type: "lowpass" });
    },
    finish: () => [0, 2, 3, 5, 7, 10].forEach((k, i) => setTimeout(() => ring(hz(SCALE[k]), 0.18, 1.2), i * 130)),
  };
}

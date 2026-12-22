// Every picture in the game is painted here on a canvas: glazes, brushwork, gold seams.
import * as THREE from "three";
import { rng } from "./course.js";

function canvas(w, h, paint) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  paint(c.getContext("2d"), w, h);
  return c;
}

function texture(c, repeat) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// A crack that wanders and forks.
function crack(g, r, x, y, angle, length, width) {
  g.lineWidth = width;
  g.beginPath();
  g.moveTo(x, y);
  const forks = [];
  for (let d = 0; d < length; d += 12) {
    angle += (r() - 0.5) * 0.9;
    x += Math.cos(angle) * 12;
    y += Math.sin(angle) * 12;
    g.lineTo(x, y);
    if (r() < 0.16) forks.push([x, y, angle + (r() < 0.5 ? -1 : 1), length * 0.4]);
  }
  g.stroke();
  if (length > 40) forks.forEach((f) => crack(g, r, ...f, width * 0.7));
}

export function tileTexture() {
  return texture(
    canvas(256, 256, (g, w) => {
      const r = rng(5);
      g.fillStyle = "#fff";
      g.fillRect(0, 0, w, w);
      g.strokeStyle = "rgba(70,60,70,.16)";
      for (let i = 0; i < 9; i++) crack(g, r, r() * w, r() * w, r() * 6.3, 130, 1.4);
      const v = g.createRadialGradient(w / 2, w / 2, w * 0.3, w / 2, w / 2, w * 0.74);
      v.addColorStop(0, "rgba(60,40,50,0)");
      v.addColorStop(1, "rgba(60,40,50,.28)");
      g.fillStyle = v;
      g.fillRect(0, 0, w, w);
    })
  );
}

// Overlapping wave scales, the sea under the path.
export function seaTexture() {
  const c = canvas(256, 256, (g, w) => {
    g.fillStyle = "#b9b9b9";
    g.fillRect(0, 0, w, w);
    const R = 64;
    for (let row = -1; row <= 9; row++)
      for (let col = -1; col <= 3; col++) {
        const x = col * R * 2 + (row & 1 ? R : 0);
        const y = row * (R / 2);
        for (let k = 4; k > 0; k--) {
          g.beginPath();
          g.arc(x, y + R / 2, (R * k) / 4 - 1, 0, 7);
          g.fillStyle = k & 1 ? "#c9c9c9" : "#a9a9a9";
          g.fill();
          g.lineWidth = 3;
          g.strokeStyle = "#f4f4f4";
          g.stroke();
        }
      }
  });
  const t = texture(c, true);
  t.repeat.set(26, 26);
  return t;
}

const STYLES = [
  { base: "#f7f4ec", ink: "#23469c" },
  { base: "#a8cdbd", ink: "#4d8576" },
  { base: "#2a2b3d", ink: "#d9a944" },
  { base: "#e2b56a", ink: "#7a3d22" },
];

// Brushed bands around a pot; u wraps around it, v runs from foot to lip.
function bands(g, w, h, { base, ink }, r) {
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = g.fillStyle = ink;
  g.lineCap = "round";
  let y = h * 0.05;
  while (y < h * 0.95) {
    const band = h * (0.09 + r() * 0.12);
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(w, y);
    g.stroke();
    const kind = Math.floor(r() * 5);
    const n = 16;
    const step = w / n;
    const m = y + band / 2;
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * step;
      g.lineWidth = 4;
      g.beginPath();
      if (kind === 0) {
        g.arc(x, y + band * 0.85, step * 0.42, Math.PI, 0);
        g.stroke();
        g.beginPath();
        g.arc(x, y + band * 0.85, step * 0.2, Math.PI, 0);
        g.stroke();
      } else if (kind === 1) {
        g.arc(x, m, Math.min(step, band) * 0.17, 0, 7);
        g.fill();
      } else if (kind === 2) {
        g.ellipse(x, m, step * 0.17, band * 0.36, 0.5, 0, 7);
        g.fill();
      } else if (kind === 3) {
        g.moveTo(x - step / 2, y + band * 0.75);
        g.lineTo(x, y + band * 0.25);
        g.lineTo(x + step / 2, y + band * 0.75);
        g.stroke();
      }
    }
    y += band;
  }
}

export function potTextures() {
  return STYLES.map((s, i) => texture(canvas(512, 512, (g, w, h) => bands(g, w, h, s, rng(i + 3)))));
}

export function redTexture() {
  return texture(
    canvas(256, 256, (g, w) => {
      g.fillStyle = "#fff";
      g.fillRect(0, 0, w, w);
      g.fillStyle = "rgba(90,0,0,.32)";
      for (let i = 0; i < 4; i++) g.fillRect(0, i * 64 + 22, w, 9);
      g.fillStyle = "#ffd98a";
      for (let i = 0; i < 8; i++)
        for (let k = 0; k < 4; k++) {
          g.beginPath();
          g.arc(i * 32 + 16, k * 64 + 52, 5, 0, 7);
          g.fill();
        }
    }),
    true
  );
}

export function glowTexture() {
  return texture(
    canvas(64, 64, (g) => {
      const v = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      v.addColorStop(0, "rgba(255,255,255,1)");
      v.addColorStop(0.4, "rgba(255,255,255,.55)");
      v.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = v;
      g.fillRect(0, 0, 64, 64);
    })
  );
}

// The runner's own glaze. Each break adds one gold seam, for good.
export function runnerSkin() {
  const color = document.createElement("canvas");
  const metal = document.createElement("canvas");
  color.width = metal.width = 512;
  color.height = metal.height = 256;
  const map = texture(color);
  const metalMap = new THREE.CanvasTexture(metal);
  const draw = (seams) => {
    const g = color.getContext("2d");
    const m = metal.getContext("2d");
    g.fillStyle = "#fbf8f0";
    g.fillRect(0, 0, 512, 256);
    g.strokeStyle = g.fillStyle = "#23469c";
    g.lineWidth = 6;
    [58, 176].forEach((y) => {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(512, y);
      g.stroke();
    });
    for (let i = 0; i < 16; i++) {
      g.lineWidth = 4;
      g.beginPath();
      g.arc(i * 32 + 16, 170, 13, Math.PI, 0);
      g.stroke();
      g.beginPath();
      g.arc(i * 32 + 16, 170, 6, Math.PI, 0);
      g.stroke();
      g.beginPath();
      g.arc(i * 32, 76, 4, 0, 7);
      g.fill();
    }
    // green = roughness, blue = metalness
    m.fillStyle = "rgb(0,60,0)";
    m.fillRect(0, 0, 512, 256);
    for (let i = 0; i < Math.min(seams, 16); i++)
      [
        [g, "#e2a324"],
        [m, "rgb(0,70,255)"],
      ].forEach(([ctx, ink]) => {
        const r = rng(i + 40);
        ctx.strokeStyle = ink;
        ctx.lineJoin = "round";
        crack(ctx, r, ((i * 197) % 460) + 26, 40 + r() * 150, r() * 6.3, 110, 7);
      });
    map.needsUpdate = metalMap.needsUpdate = true;
  };
  draw(0);
  return { map, metalMap, draw };
}

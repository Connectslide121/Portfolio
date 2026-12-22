// Draws the course. Rule of the art: iron-red glaze is the only thing that can
// break you, gold is the only thing worth touching, everything else is scenery.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { LANE, rng } from "./course.js";
import {
  PEND,
  STAMP_UP,
  SWEEP_R,
  WHEEL_R,
  pendAngle,
  spikeY,
  stampWarn,
  stampY,
  sweepAngle,
  wheelX,
} from "./sim.js";
import { glowTexture, potTextures, redTexture, seaTexture, tileTexture } from "./textures.js";
import { makeRunner } from "./runner.js";

// One time of day per room.
const PALETTES = [
  { sky: "#79aebb", haze: "#f8d9c2", sea: "#7fb3b0", a: "#f6f0e2", b: "#a3cdbf", sun: "#fff0d2", key: 3.0, fill: 1.1, ink: "#2b2140" },
  { sky: "#3f9aa3", haze: "#d6ebde", sea: "#3f9096", a: "#fdf9ef", b: "#6fb3a2", sun: "#ffffff", key: 3.3, fill: 1.2, ink: "#17343c" },
  { sky: "#cf7d55", haze: "#fad29a", sea: "#b07a58", a: "#faecd0", b: "#dba656", sun: "#ffe3a0", key: 3.2, fill: 1.0, ink: "#46210f" },
  { sky: "#2b3f8e", haze: "#c3aed6", sea: "#3a4c93", a: "#eceffb", b: "#5470c2", sun: "#ffd9e4", key: 2.5, fill: 1.0, ink: "#16163a" },
  { sky: "#0f1230", haze: "#54386a", sea: "#262a5c", a: "#cfc9e6", b: "#454b86", sun: "#ffb877", key: 2.4, fill: 0.9, ink: "#fff3df" },
].map((p) => {
  const q = { ...p };
  ["sky", "haze", "sea", "a", "b", "sun"].forEach((k) => (q[k] = new THREE.Color(p[k])));
  return q;
});

const AHEAD = 78;
const TILE_ROWS = 46;
const MAX_SHARDS = 260;
const SEA_Y = -9;

export function makeWorld(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog("#fff", 26, AHEAD);
  const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 400);

  const hemi = new THREE.HemisphereLight("#fff", "#8a7a90", 1);
  const sun = new THREE.DirectionalLight("#fff", 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 22, bottom: -12, near: 1, far: 60 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  scene.add(hemi, sun, sun.target);

  // Soft boxes to reflect: this is what makes the glaze look wet.
  {
    const room = new THREE.Scene();
    const box = (color, power, x, y, z, w, h) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide })
      );
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      room.add(m);
    };
    room.background = new THREE.Color("#8d8794");
    box("#fff6e6", 7, 0, 9, -3, 7, 4);
    box("#ffe2c4", 4, -9, 4, 2, 3, 8);
    box("#cfe4ff", 3, 9, 3, 4, 3, 8);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(room, 0.03).texture;
    scene.environmentIntensity = 0.55;
    pmrem.dispose();
  }

  // ---- sky and sea ----
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { sky: { value: new THREE.Color() }, haze: { value: new THREE.Color() }, sun: { value: new THREE.Color() } },
    vertexShader: "varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: `uniform vec3 sky, haze, sun; varying vec3 d;
      void main(){
        vec3 n = normalize(d);
        float k = smoothstep(.02, .7, n.y);
        vec3 c = mix(haze, sky, k) + sun * .5 * k * (1. - k);
        float a = distance(n, normalize(vec3(.12,.2,-1.)));
        c = mix(c, sun, smoothstep(.142,.136,a) * smoothstep(.0,.09,n.y));
        c += sun * .16 * smoothstep(.7,.1,a);
        gl_FragColor = vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(200, 32, 20), skyMat);
  const seaMap = seaTexture();
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), new THREE.MeshBasicMaterial({ map: seaMap }));
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = SEA_Y;
  scene.add(sky, sea);

  // ---- materials ----
  const std = (color, roughness, extra) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });
  const redMap = redTexture();
  const red = std("#d3301c", 0.22, { map: redMap, emissive: "#8c1408", emissiveIntensity: 0.35 });
  const redPlain = std("#d3301c", 0.22, { emissive: "#8c1408", emissiveIntensity: 0.35 });
  const goldMat = std("#ffc02e", 0.22, { metalness: 0.3, emissive: "#d98200", emissiveIntensity: 0.5 });
  const wood = std("#5d3a2c", 0.7);
  const dark = std("#2a2030", 0.8);
  const celadon = std("#93c4b4", 0.2);
  const pots = potTextures().map((map) => std("#fff", 0.22, { map }));

  // ---- floor tiles: one instanced ring of rows that travels with the runner ----
  const tileGeo = new RoundedBoxGeometry(LANE * 0.965, 0.5, LANE * 0.965, 2, 0.1);
  const tiles = new THREE.InstancedMesh(tileGeo, std("#fff", 0.28, { map: tileTexture() }), TILE_ROWS * 3);
  tiles.receiveShadow = true;
  tiles.frustumCulled = false;
  tiles.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(TILE_ROWS * 9), 3);
  scene.add(tiles);

  // ---- gold ----
  const flakeGeo = new THREE.OctahedronGeometry(0.24);
  flakeGeo.scale(0.8, 1.15, 0.35);
  const flakes = new THREE.InstancedMesh(flakeGeo, goldMat, 60);
  flakes.frustumCulled = false;
  scene.add(flakes);

  // ---- shards: broken porcelain that stays where it fell ----
  const shardGeo = new THREE.TetrahedronGeometry(0.2);
  shardGeo.scale(1, 0.32, 1.2);
  const shards = new THREE.InstancedMesh(shardGeo, std("#fff", 0.25), MAX_SHARDS);
  shards.castShadow = true;
  shards.frustumCulled = false;
  shards.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SHARDS * 3).fill(1), 3);
  scene.add(shards);
  const bits = Array.from({ length: MAX_SHARDS }, () => ({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: 0, rest: true, size: 1 }));
  let nextBit = 0;

  // ---- steam and embers ----
  const glow = glowTexture();
  const puffs = Array.from({ length: 16 }, () => {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, transparent: true, opacity: 0, depthWrite: false }));
    m.userData.life = 0;
    scene.add(m);
    return m;
  });
  let puffAt = 0;
  let puffIndex = 0;
  const EMBERS = 70;
  const emberPos = new Float32Array(EMBERS * 3);
  const emberSeed = Array.from({ length: EMBERS }, (_, i) => rng(i + 90)).map((r) => [r(), r(), r(), r()]);
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute("position", new THREE.BufferAttribute(emberPos, 3));
  const embers = new THREE.Points(
    emberGeo,
    new THREE.PointsMaterial({ map: glow, color: "#ff8a2a", size: 0.34, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })
  );
  embers.frustumCulled = false;
  scene.add(embers);

  const runner = makeRunner();
  scene.add(runner.root);

  // ---- trap models ----
  const lathe = (pts, seg = 24) =>
    new THREE.LatheGeometry(new THREE.SplineCurve(pts.map(([x, y]) => new THREE.Vector2(x, y))).getPoints(24), seg);
  const at = (geo, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z);
    return geo.clone().applyMatrix4(m);
  };
  const vaseGeo = lathe([[0.02, 0], [0.42, 0], [0.5, 0.15], [0.82, 0.85], [0.72, 1.45], [0.36, 1.85], [0.34, 2.05], [0.52, 2.25]]);
  const cone = new THREE.ConeGeometry(0.17, 0.95, 10);
  const spikeGeo = mergeGeometries([-0.55, 0, 0.55].flatMap((x) => [-0.55, 0, 0.55].map((z) => at(cone, x, 0, z))));
  const plateGeo = new RoundedBoxGeometry(1.75, 0.08, 1.75, 1, 0.03);
  const ringGeo = new THREE.RingGeometry(0.62, 0.8, 32);
  const stampGeo = new RoundedBoxGeometry(1.6, 0.66, 1.4, 2, 0.12);
  const wheelGeo = mergeGeometries([
    at(new THREE.CylinderGeometry(WHEEL_R * 0.86, WHEEL_R * 0.86, 0.3, 28).toNonIndexed(), 0, 0, 0, Math.PI / 2),
    ...Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2;
      return at(new THREE.ConeGeometry(0.15, 0.3, 6).toNonIndexed(), Math.cos(a) * WHEEL_R * 0.92, Math.sin(a) * WHEEL_R * 0.92, 0, 0, 0, a - Math.PI / 2);
    }),
  ]);
  const cyl = (r, h, seg = 16) => new THREE.CylinderGeometry(r, r, h, seg);
  const mesh = (geo, mat, x = 0, y = 0, z = 0, cast = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = cast;
    return m;
  };
  const span = (lanes) => {
    const a = Math.min(...lanes) * LANE - LANE / 2;
    const b = Math.max(...lanes) * LANE + LANE / 2;
    return { mid: (a + b) / 2, w: b - a };
  };

  const BUILD = {
    bar(h, g) {
      const { mid, w } = span(h.lanes);
      const roll = mesh(cyl(0.25, w - 0.5), red, mid, 0.46);
      roll.rotation.z = Math.PI / 2;
      g.add(roll);
      [-1, 1].forEach((e) => {
        const cap = mesh(cyl(0.31, 0.14), goldMat, mid + e * (w / 2 - 0.22), 0.46);
        cap.rotation.z = Math.PI / 2;
        g.add(cap, mesh(new RoundedBoxGeometry(0.16, 0.6, 0.3, 1, 0.04), wood, mid + e * (w / 2 - 0.1), 0.28));
      });
      g.userData.move = (t) => (roll.rotation.x = -t * 5);
    },
    beam(h, g) {
      const { mid, w } = span(h.lanes);
      const slab = mesh(new RoundedBoxGeometry(w - 0.1, 0.85, 0.5, 2, 0.12), red, mid, 1.62);
      g.add(slab, mesh(new RoundedBoxGeometry(w + 0.25, 0.16, 0.66, 1, 0.05), goldMat, mid, 2.12));
      [-1, 1].forEach((e) => g.add(mesh(cyl(0.1, 2.2, 10), wood, mid + (e * w) / 2, 1.1)));
    },
    wall(h, g) {
      g.add(mesh(vaseGeo, red, h.lane * LANE, 0));
      const lip = mesh(new THREE.TorusGeometry(0.5, 0.06, 8, 24), goldMat, h.lane * LANE, 2.24);
      lip.rotation.x = Math.PI / 2;
      g.add(lip);
    },
    stamp(h, g) {
      const x = h.lane * LANE;
      const head = new THREE.Group();
      head.add(mesh(stampGeo, red, 0, 0.35), mesh(new RoundedBoxGeometry(1.68, 0.12, 1.48, 1, 0.05), goldMat, 0, 0.7), mesh(cyl(0.11, 7, 12), wood, 0, 4.2));
      const mark = mesh(ringGeo, new THREE.MeshBasicMaterial({ color: "#d3301c", transparent: true }), x, 0.02, 0, false);
      mark.rotation.x = -Math.PI / 2;
      g.add(head, mark);
      g.userData.move = (t) => {
        const y = stampY(h, t);
        const warn = stampWarn(h, t);
        head.position.set(x + Math.sin(t * 70) * 0.035 * warn, y, 0);
        const near = 1 - y / STAMP_UP;
        mark.scale.setScalar(1.25 - 0.45 * Math.max(near, warn));
        mark.material.opacity = 0.35 + 0.65 * Math.max(near, warn);
      };
    },
    pend(h, g) {
      const arm = new THREE.Group();
      arm.position.y = PEND.pivot;
      const ball = mesh(new THREE.SphereGeometry(PEND.r, 24, 18), red, 0, -PEND.arm);
      const band = mesh(new THREE.TorusGeometry(PEND.r, 0.07, 8, 32), goldMat, 0, -PEND.arm);
      band.rotation.x = Math.PI / 2;
      arm.add(ball, band, mesh(cyl(0.07, PEND.arm, 8), wood, 0, -PEND.arm / 2));
      g.add(arm, mesh(new RoundedBoxGeometry(10.4, 0.36, 0.36, 1, 0.08), wood, 0, PEND.pivot));
      [-1, 1].forEach((e) => g.add(mesh(cyl(0.2, 16, 12), celadon, e * 5, PEND.pivot - 8), mesh(new THREE.SphereGeometry(0.34, 14, 10), goldMat, e * 5, PEND.pivot + 0.3)));
      g.userData.move = (t) => (arm.rotation.z = pendAngle(h, t));
    },
    spike(h, g) {
      const x = h.lane * LANE;
      const s = mesh(spikeGeo, redPlain, x);
      g.add(mesh(plateGeo, dark, x, 0.02, 0, false), s);
      g.userData.move = (t) => (s.position.y = -0.46 + spikeY(h, t) * 0.9);
    },
    wheel(h, g) {
      const w = new THREE.Group();
      const hub = mesh(cyl(0.2, 0.4), goldMat);
      hub.rotation.x = Math.PI / 2;
      w.add(mesh(wheelGeo, redPlain), hub);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        w.add(mesh(new THREE.SphereGeometry(0.07, 8, 6), goldMat, Math.cos(a) * 0.42, Math.sin(a) * 0.42, 0.15));
      }
      w.position.y = WHEEL_R;
      g.add(w, mesh(new THREE.BoxGeometry(LANE * 3 - 0.3, 0.03, 0.4), dark, 0, 0.01, 0, false));
      g.userData.move = (t) => {
        w.position.x = wheelX(h, t);
        w.rotation.z = -w.position.x / WHEEL_R;
      };
    },
    sweep(h, g) {
      const arm = new THREE.Group();
      const rod = mesh(cyl(0.15, SWEEP_R * 2), red, 0, 0.36);
      rod.rotation.z = Math.PI / 2;
      arm.add(rod);
      [-1, 1].forEach((e) => arm.add(mesh(new THREE.SphereGeometry(0.22, 14, 10), goldMat, e * SWEEP_R, 0.36)));
      const post = mesh(vaseGeo, red);
      post.scale.set(0.58, 0.7, 0.58);
      g.add(arm, post);
      g.userData.move = (t) => (arm.rotation.y = -sweepAngle(h, t));
    },
  };

  // ---- per course ----
  let C = null;
  let traps = [];
  let gates = [];
  let scenery = [];
  let courseGroup = null;
  const potGeos = [
    lathe([[0.02, 0], [0.5, 0], [0.62, 0.2], [1.25, 1.5], [1.1, 2.5], [0.5, 3.1], [0.46, 3.5], [0.72, 3.8]]),
    lathe([[0.02, 0], [0.7, 0], [0.8, 0.2], [0.62, 1.2], [1.1, 2.4], [1.0, 3.2], [0.4, 3.8], [0.3, 5], [0.55, 5.4]]),
    lathe([[0.02, 0], [0.6, 0], [0.5, 0.3], [1.5, 1.2], [1.9, 2.1], [1.95, 2.2]]),
    lathe([[0.02, 0], [0.8, 0], [1.5, 0.8], [1.6, 1.6], [1.0, 2.4], [0.7, 2.6], [0.9, 2.8]]),
  ];
  pots.forEach((m) => (m.side = THREE.DoubleSide));

  function load(course) {
    if (courseGroup) {
      scene.remove(courseGroup);
      courseGroup.traverse((o) => {
        if (o.isMesh && o.userData.own) o.geometry.dispose();
      });
    }
    C = course;
    courseGroup = new THREE.Group();
    scene.add(courseGroup);
    traps = C.hazards.map((h) => {
      const g = new THREE.Group();
      BUILD[h.kind](h, g);
      g.position.z = -h.s;
      g.visible = false;
      g.userData.h = h;
      courseGroup.add(g);
      return g;
    });
    const ring = new THREE.TorusGeometry(4.7, 0.42, 16, 56);
    const inner = new THREE.TorusGeometry(4.28, 0.09, 8, 56);
    gates = C.gates.map((s, i) => {
      const g = new THREE.Group();
      const last = i === C.gates.length - 1;
      g.add(mesh(ring, last ? goldMat : pots[i % 2]), mesh(inner, goldMat));
      g.position.set(0, 2.3, -s);
      g.userData.s = s;
      courseGroup.add(g);
      return g;
    });
    const r = rng(C.n + 500);
    scenery = [];
    for (let s = -8; s < C.length + 90; s += 5.5)
      [-1, 1].forEach((side) => {
        if (r() < 0.16) return;
        const m = mesh(potGeos[Math.floor(r() * 4)], pots[Math.floor(r() * 4)], 0, 0, 0, false);
        const far = r();
        const size = 1.1 + far * 2.3 + r() * 0.8;
        m.scale.setScalar(size);
        m.position.set(side * (6.8 + size * 1.5 + far * 13), SEA_Y - 1 + r() * (4 + far * 3), -s - r() * 4);
        m.rotation.set((r() - 0.5) * 0.35, r() * 6, (r() - 0.5) * 0.35);
        m.userData = { s, y: m.position.y, phase: r() * 6 };
        courseGroup.add(m);
        scenery.push(m);
      });
  }

  // ---- shards ----
  const PORCELAIN = [new THREE.Color("#fbf8f0"), new THREE.Color("#fbf8f0"), new THREE.Color("#2b50aa"), new THREE.Color("#eab036")];
  const RED = [new THREE.Color("#d3301c"), new THREE.Color("#a01f10"), new THREE.Color("#eab036")];
  function shatter(x, y, s, speed, count = 26, kind = "pot") {
    const colors = kind === "red" ? RED : PORCELAIN;
    for (let i = 0; i < count; i++) {
      const b = bits[nextBit];
      const a = Math.random() * 6.3;
      b.on = true;
      b.rest = false;
      b.size = 0.5 + Math.random() * 0.9;
      b.p.set(x + Math.cos(a) * 0.3, y + 0.3 + Math.random() * 0.6, -s + Math.sin(a) * 0.3);
      b.v.set(Math.cos(a) * (1 + Math.random() * 3.5), 2 + Math.random() * 5.5, Math.sin(a) * 3 - speed * (0.2 + Math.random() * 0.5));
      b.r.set(Math.random() * 6, Math.random() * 6, 0);
      b.w = 6 + Math.random() * 12;
      shards.setColorAt(nextBit, colors[Math.floor(Math.random() * colors.length)]);
      nextBit = (nextBit + 1) % MAX_SHARDS;
    }
    shards.instanceColor.needsUpdate = true;
  }

  const M = new THREE.Matrix4();
  const Q = new THREE.Quaternion();
  const V = new THREE.Vector3();
  const S3 = new THREE.Vector3();
  const E = new THREE.Euler();

  function floorUnder(x, z) {
    if (Math.abs(x) > LANE * 1.5) return false;
    const lane = Math.max(-1, Math.min(1, Math.round(x / LANE)));
    return !C.gaps.some((g) => -z > g.a && -z < g.b && g.lanes.includes(lane));
  }

  function moveShards(dt) {
    bits.forEach((b, i) => {
      if (b.on && !b.rest) {
        b.v.y -= 22 * dt;
        b.p.addScaledVector(b.v, dt);
        b.r.x += b.w * dt;
        b.r.z += b.w * 0.7 * dt;
        if (b.p.y < 0.06 && b.p.y > -0.5 && b.v.y < 0 && floorUnder(b.p.x, b.p.z)) {
          b.p.y = 0.06;
          b.v.set(b.v.x * 0.5, -b.v.y * 0.34, b.v.z * 0.5);
          b.w *= 0.5;
          if (b.v.y < 0.6) {
            b.rest = true;
            b.r.set(0, b.r.y, 0);
          }
        }
        if (b.p.y < SEA_Y) b.on = false;
      }
      M.compose(b.p, Q.setFromEuler(b.r), S3.setScalar(b.on ? b.size : 0));
      shards.setMatrixAt(i, M);
    });
    shards.instanceMatrix.needsUpdate = true;
  }

  // ---- palette ----
  const now = { ...PALETTES[0] };
  ["sky", "haze", "sea", "a", "b", "sun"].forEach((k) => (now[k] = PALETTES[0][k].clone()));
  function paint(room, k) {
    const p = PALETTES[room];
    ["sky", "haze", "sea", "a", "b", "sun"].forEach((key) => now[key].lerp(p[key], k));
    now.key += (p.key - now.key) * k;
    now.fill += (p.fill - now.fill) * k;
    skyMat.uniforms.sky.value.copy(now.sky);
    skyMat.uniforms.haze.value.copy(now.haze);
    skyMat.uniforms.sun.value.copy(now.sun);
    scene.fog.color.copy(now.haze);
    sea.material.color.copy(now.sea);
    sun.color.copy(now.sun);
    sun.intensity = now.key;
    hemi.color.copy(now.haze);
    hemi.groundColor.copy(now.sea);
    hemi.intensity = now.fill;
  }

  // Things rise into place ahead and drop away behind the runner.
  const drop = (behind) => (behind > 0 ? -behind * behind * 0.55 : 0);
  const rise = (ahead) => {
    const k = Math.max(0, (ahead - 44) / 26);
    return -k * k * 9;
  };

  const cam = { x: 0, shake: 0 };
  let portrait = true;

  function draw(S, view, dt) {
    // view: { time, mode, room, gold: Set, broken: Set, visible, build }
    const { time } = view;
    const lost = view.mode === "title" ? 6 : 2.6;
    paint(view.room, 1 - Math.exp(-dt * 1.6));

    // floor
    const row0 = Math.floor(S.s / LANE) - 6;
    let i = 0;
    for (let row = row0; row < row0 + TILE_ROWS; row++)
      for (let lane = -1; lane <= 1; lane++, i++) {
        const mid = (row + 0.5) * LANE;
        const gone = C.gaps.some((g) => mid > g.a && mid < g.b && g.lanes.includes(lane)) || mid > C.length + LANE * 9;
        const n = ((row * 7 + lane * 13) % 5) / 5;
        const behind = S.s - mid - lost - Math.abs(n) * 1.5;
        let y = -0.25 + drop(behind) + rise(mid - S.s + n * 5);
        if (S.y < 0.05 && Math.abs(mid - S.s) < LANE / 2 && Math.abs(lane * LANE - S.x) < LANE / 2 && view.mode === "run") y -= 0.05;
        E.set(behind > 0 ? behind * 0.12 * (n - 0.4) : 0, 0, behind > 0 ? behind * 0.1 * (0.5 - n) : 0);
        M.compose(V.set(lane * LANE, y, -mid), Q.setFromEuler(E), S3.setScalar(gone ? 0 : 1));
        tiles.setMatrixAt(i, M);
        tiles.setColorAt(i, (row + lane) & 1 ? now.b : now.a);
      }
    tiles.instanceMatrix.needsUpdate = true;
    tiles.instanceColor.needsUpdate = true;

    // traps, gates, pots
    for (const g of traps) {
      const { h, move } = g.userData;
      const ahead = h.s - S.s;
      g.visible = ahead < 66 && ahead > -9 && !view.broken.has(h.id);
      if (!g.visible) continue;
      g.position.y = drop(-ahead - lost + 0.6) + rise(ahead);
      if (move) move(S.t);
    }
    for (const g of gates) {
      const ahead = g.userData.s - S.s;
      g.visible = ahead < 75 && ahead > -9;
      g.position.y = 2.3 + rise(ahead) + drop(-ahead - 5);
      g.rotation.z = time * 0.12;
    }
    for (const m of scenery) {
      const ahead = m.userData.s - S.s;
      m.visible = ahead < 82 && ahead > -14;
      if (m.visible) m.position.y = m.userData.y + Math.sin(time * 0.6 + m.userData.phase) * 0.35;
    }

    // gold
    let f = 0;
    for (let k = 0; k < C.gold.length && f < 60; k++) {
      const c = C.gold[k];
      const ahead = c.s - S.s;
      if (ahead < -3 || ahead > 60 || view.gold.has(k)) continue;
      E.set(0, time * 3 + c.s, 0);
      M.compose(V.set(c.lane * LANE, c.y + rise(ahead) + Math.sin(time * 3 + c.s) * 0.06, -c.s), Q.setFromEuler(E), S3.setScalar(1));
      flakes.setMatrixAt(f++, M);
    }
    flakes.count = f;
    flakes.instanceMatrix.needsUpdate = true;

    moveShards(dt);

    // runner
    runner.root.visible = view.visible && !(S.safe > 0 && S.safe < 1.1 && Math.floor(time * 14) & 1);
    runner.root.scale.setScalar(view.build);
    runner.glaze.emissive.set(view.shield ? "#b87400" : "#000");
    runner.glaze.emissiveIntensity = view.shield ? 0.42 + Math.sin(time * 6) * 0.16 : 0;
    const steps = runner.pose(S, C, dt, time);

    // steam from the spout
    puffAt -= dt;
    if (view.visible && puffAt < 0) {
      puffAt = S.v > 2 ? 0.07 : 0.28;
      const p = puffs[puffIndex++ % puffs.length];
      runner.root.updateMatrixWorld(true);
      p.position.copy(runner.tip());
      p.userData.life = 1;
    }
    puffs.forEach((p) => {
      const life = (p.userData.life = Math.max(0, p.userData.life - dt * 1.3));
      p.position.y += dt * 0.9;
      p.scale.setScalar(0.14 + (1 - life) * 0.55);
      p.material.opacity = life * 0.5;
    });

    // fire front
    const near = Math.max(0, 1 - (S.s - S.fire - 1) / 11);
    embers.visible = near > 0.02 && view.mode !== "title";
    if (embers.visible) {
      emberSeed.forEach(([a, b, c, d], k) => {
        const life = (time * (0.5 + b * 0.8) + a) % 1;
        emberPos[k * 3] = (c - 0.5) * 9 + Math.sin(time * 2 + a * 9) * 0.3;
        emberPos[k * 3 + 1] = -0.5 + life * (2 + near * 4);
        emberPos[k * 3 + 2] = -S.s + 0.8 + d * 4 + (1 - near) * 3;
      });
      emberGeo.attributes.position.needsUpdate = true;
      embers.material.opacity = Math.min(1, near * 1.3);
    }

    // light and camera follow
    sun.position.set(S.x * 0.3 - 7, 17, -S.s - 5 + 9);
    sun.target.position.set(S.x * 0.3, 0, -S.s - 5);
    sky.position.set(0, 0, -S.s);
    sea.position.z = -S.s - 40;
    seaMap.offset.set(time * 0.006, ((S.s + 40) / 10) % 1);

    cam.x += (S.x * 0.62 - cam.x) * (1 - Math.exp(-dt * 9));
    cam.shake *= Math.exp(-dt * 7);
    const jx = (Math.random() - 0.5) * cam.shake;
    const jy = (Math.random() - 0.5) * cam.shake;
    if (view.mode === "title") {
      const a = Math.sin(time * 0.35) * 0.4;
      const d = portrait ? 4.6 : 4.2;
      camera.position.set(Math.sin(a) * d, 1.7, -S.s - Math.cos(a) * d);
      camera.lookAt(portrait ? 0 : -1.5, portrait ? 0.95 : 1.15, -S.s);
      cam.blend = 0;
    } else if (view.mode === "done") {
      // Turn round to look the runner in the face, above the result card.
      const a = Math.sin(time * 0.5) * 0.5;
      camera.position.set(S.x + Math.sin(a) * 4.6, 1.5, -S.s - Math.cos(a) * 4.6);
      camera.lookAt(S.x - (portrait ? 0 : 1.6), portrait ? -0.75 : 0.5, -S.s);
    } else {
      cam.blend = Math.min(1, (cam.blend || 0) + dt * 1.5);
      const e = 1 - (1 - cam.blend) ** 3;
      const back = portrait ? 7.6 : 7;
      camera.position.set(cam.x + jx, 2 + e * (portrait ? 3.5 : 2.6) + jy, -S.s + 2 + e * (back - 2));
      camera.lookAt(cam.x * 0.85 + jx, 0.9, -S.s - 6.5);
    }
    renderer.render(scene, camera);
    return steps;
  }

  let ratio = Math.min(window.devicePixelRatio || 1, 2);
  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    portrait = h > w;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Keep all three lanes in view however narrow the phone is.
    camera.fov = portrait ? Math.min(86, 2 * Math.atan(0.36 / camera.aspect) * 57.3) : 54;
    camera.updateProjectionMatrix();
  }
  resize();

  // Called when frames come in slowly: draw fewer pixels before dropping frames.
  function lighten() {
    if (ratio <= 1) return false;
    ratio = Math.max(1, ratio * 0.8);
    resize();
    return true;
  }

  return {
    load,
    draw,
    resize,
    lighten,
    shatter,
    shake: (k) => (cam.shake = k),
    setSeams: runner.setSeams,
    snapTo: (room) => paint(room, 1),
    ink: (room) => PALETTES[room].ink,
    info: () => ({ ...renderer.info.render, ratio }),
  };
}

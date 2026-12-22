// The runner: a porcelain teapot on two stubby legs.
import * as THREE from "three";
import { runnerSkin } from "./textures.js";

export function makeRunner() {
  const skin = runnerSkin();
  const glaze = new THREE.MeshStandardMaterial({
    map: skin.map,
    metalnessMap: skin.metalMap,
    roughnessMap: skin.metalMap,
    metalness: 1,
    roughness: 1,
  });
  const white = new THREE.MeshStandardMaterial({ color: "#fbf8f0", roughness: 0.25 });
  const blue = new THREE.MeshStandardMaterial({ color: "#23469c", roughness: 0.3 });
  const ink = new THREE.MeshStandardMaterial({ color: "#191a2b", roughness: 0.15 });

  const root = new THREE.Group();
  const pot = new THREE.Group(); // squashes and leans; legs hang from root
  root.add(pot);
  const mesh = (geo, mat, parent = pot) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    parent.add(m);
    return m;
  };

  const profile = [
    [0.02, 0],
    [0.27, 0],
    [0.3, 0.05],
    [0.44, 0.2],
    [0.5, 0.38],
    [0.46, 0.56],
    [0.33, 0.7],
    [0.29, 0.73],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const curve = new THREE.SplineCurve(profile);
  mesh(new THREE.LatheGeometry(curve.getPoints(22), 32), glaze);

  const lid = new THREE.Group();
  lid.position.y = 0.72;
  pot.add(lid);
  const dome = mesh(new THREE.SphereGeometry(0.31, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2), white, lid);
  dome.scale.y = 0.45;
  const rim = mesh(new THREE.TorusGeometry(0.3, 0.03, 8, 28), blue, lid);
  rim.rotation.x = Math.PI / 2;
  mesh(new THREE.SphereGeometry(0.085, 14, 10), blue, lid).position.y = 0.2;

  const spout = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.4, 0.26, 0),
    new THREE.Vector3(0.6, 0.34, 0),
    new THREE.Vector3(0.68, 0.52, 0),
    new THREE.Vector3(0.82, 0.66, 0),
  ]);
  mesh(new THREE.TubeGeometry(spout, 14, 0.085, 10), white);
  const lip = mesh(new THREE.TorusGeometry(0.085, 0.025, 8, 16), blue);
  lip.position.set(0.82, 0.66, 0);
  lip.rotation.set(Math.PI / 2, 0.8, 0);
  const handle = mesh(new THREE.TorusGeometry(0.21, 0.05, 10, 24, Math.PI * 1.15), white);
  handle.position.set(-0.46, 0.42, 0);
  handle.rotation.z = Math.PI * 0.43;

  // The face looks forward (-z): the player meets it on the title screen.
  [-1, 1].forEach((side) => {
    const eye = mesh(new THREE.SphereGeometry(0.058, 14, 12), ink);
    eye.position.set(side * 0.15, 0.45, -0.465);
    eye.scale.set(1, 1.35, 0.5);
    const glint = mesh(new THREE.SphereGeometry(0.018, 8, 6), white);
    glint.position.set(side * 0.15 + 0.02, 0.485, -0.495);
  });
  const smile = mesh(new THREE.TorusGeometry(0.05, 0.013, 6, 14, Math.PI), ink);
  smile.position.set(0, 0.39, -0.488);
  smile.rotation.z = Math.PI;

  const legs = [-1, 1].map((side) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.17, 0.34, 0);
    root.add(hip);
    const shin = mesh(new THREE.CylinderGeometry(0.06, 0.055, 0.3, 10), white, hip);
    shin.position.y = -0.13;
    const foot = mesh(new THREE.SphereGeometry(0.105, 14, 10), blue, hip);
    foot.scale.set(0.9, 0.62, 1.4);
    foot.position.set(0, -0.28, -0.045);
    return hip;
  });

  let stride = 0;
  let squash = 0;
  let wasAir = false;

  function pose(S, C, dt, time) {
    const speed = S.v / C.v;
    const air = S.y > 0.01 || S.falling;
    if (wasAir && !air) squash = 1;
    wasAir = air;
    squash *= Math.exp(-dt * 11);
    stride += dt * (4 + 15 * speed) * (speed > 0.05 ? 1 : 0);
    const running = speed > 0.05;
    const sliding = S.slide > 0;

    root.position.set(S.x, S.y, -S.s);
    const side = S.lane * 2.1 - S.x;
    const ease = 1 - Math.exp(-dt * 16);
    pot.rotation.z += (-side * 0.2 - pot.rotation.z) * ease;
    const lean = sliding ? 1.25 : air ? 0.16 : S.brake ? 0.26 : -0.14 * speed;
    pot.rotation.x += (lean - pot.rotation.x) * ease;
    pot.rotation.y = running ? Math.sin(stride) * 0.09 : Math.sin(time * 1.3) * 0.06;
    const bob = air || sliding ? 0 : running ? Math.abs(Math.sin(stride)) * 0.07 : Math.sin(time * 2.4) * 0.012;
    pot.position.y += ((sliding ? 0.32 : 0.36) + bob - pot.position.y) * Math.min(1, dt * 30);
    const sy = 1 - squash * 0.24 + (air ? Math.max(-0.08, Math.min(0.14, S.vy * 0.012)) : 0);
    pot.scale.set(1 / Math.sqrt(sy), sy, 1 / Math.sqrt(sy));
    lid.position.y = 0.72 + (air ? 0.09 : running ? Math.max(0, Math.sin(stride * 2)) * 0.05 : 0);
    lid.rotation.z = running ? Math.sin(stride) * 0.09 : 0;
    legs.forEach((hip, i) => {
      const swing = Math.sin(stride + i * Math.PI);
      hip.rotation.x = sliding ? -1.35 : air ? (i ? 0.9 : -0.7) : running ? swing * 0.95 : 0;
      hip.position.y = 0.34 + (running && !air && !sliding ? Math.max(0, Math.cos(stride + i * Math.PI)) * 0.08 : 0);
    });
    return Math.floor(stride / Math.PI); // step count, for footfalls
  }

  const spoutTip = new THREE.Vector3();
  return {
    root,
    glaze,
    pose,
    setSeams: skin.draw,
    tip: () => spoutTip.set(0.84, 0.72, 0).applyMatrix4(pot.matrixWorld),
  };
}

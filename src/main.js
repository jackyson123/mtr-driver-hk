import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { TrainAudio } from './audio.js';
import { STATIONS, STATION_GAP, LIMIT, stationPos, stopScore, autopilotTarget, pickIncident, WEATHERS } from './logic.js';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const rng = (() => { let seed = 987654321; return () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff; })();
const rand = (a, b) => a + rng() * (b - a);
const pick = arr => arr[Math.floor(rng() * arr.length)];

// ---------- renderer / scene ----------
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fd3e8);
scene.fog = new THREE.Fog(0x9fd3e8, 120, 900);
const camera = new THREE.PerspectiveCamera(68, 1, 0.05, 1600);

const hemi = new THREE.HemisphereLight(0xcfe8ff, 0x8a7a5f, 0.95); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2d8, 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -90; sun.shadow.camera.right = 90;
sun.shadow.camera.top = 90; sun.shadow.camera.bottom = -90;
sun.shadow.camera.far = 420; sun.shadow.bias = -0.0006;
scene.add(sun); scene.add(sun.target);
const headlight = new THREE.SpotLight(0xfff6d8, 0, 160, 0.42, 0.5, 1.2);
scene.add(headlight); scene.add(headlight.target);

// ---------- loading textures (separate uncompressed PNG files) ----------
const manager = new THREE.LoadingManager();
manager.onProgress = (u, done, total) => { $('load-fill').style.width = `${done / total * 100}%`; };
manager.onLoad = () => {
  $('load-fill').style.width = '100%';
  $('load-text').textContent = '載入完成！紙藝貼圖 1024px 原檔，冇壓縮。';
  $('start-btn').disabled = false;
};
const texLoader = new THREE.TextureLoader(manager);
const loadTex = p => { const t = texLoader.load(p); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
const facadeTex = [0,1,2,3,4,5].map(i => loadTex(`assets/facade-${i}.png`));
const paperTex = loadTex('assets/paper-cream.png');
paperTex.wrapS = paperTex.wrapT = THREE.RepeatWrapping;

const paperMat = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.96, metalness: 0, flatShading: true, ...opts });
const M = {
  rail: new THREE.MeshStandardMaterial({ color: 0xb9c2cc, roughness: 0.35, metalness: 0.85 }),
  sleeper: paperMat(0x6b5a4a), ballast: paperMat(0x8d8d90), ground: paperMat(0x9db38a),
  road: paperMat(0x5c6066), platform: paperMat(0xd8d2c4), platformEdge: paperMat(0xf2c230),
  white: paperMat(0xf7f3e8), red: paperMat(0xc8102e), dark: paperMat(0x2c3440),
  trainBody: paperMat(0xf4f6f8), trainStripe: paperMat(0xc8102e),
  glass: new THREE.MeshStandardMaterial({ color: 0x20384c, roughness: 0.15, metalness: 0.4, emissive: 0xffca7a, emissiveIntensity: 0.06 }),
  trunk: paperMat(0x7a5c42), leaf: paperMat(0x5e9464), leaf2: paperMat(0x7fae6d),
  hill: paperMat(0x7d9b78), hill2: paperMat(0x64855f), cloud: paperMat(0xffffff, { transparent: true, opacity: 0.92 }),
};
const facadeMats = facadeTex.map(t => new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 }));

function box(w, h, d, mat, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true;
  return m;
}
function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// ---------- ground / track (follows player, texture offset gives motion) ----------
const PLAYER_X = -3.4, ONCOMING_X = 3.4;
const ground = new THREE.Mesh(new THREE.PlaneGeometry(700, 1400), M.ground);
ground.rotation.x = -Math.PI / 2; ground.position.set(0, -1.6, -400); ground.receiveShadow = true; scene.add(ground);
const ballast = box(15, 0.5, 1400, M.ballast, 0, -1.35, -400, false); scene.add(ballast);
for (const tx of [PLAYER_X, ONCOMING_X]) {
  for (const off of [-0.75, 0.75]) scene.add(box(0.14, 0.18, 1400, M.rail, tx + off, -0.98, -400, false));
  scene.add(box(0.3, 0.22, 1400, M.dark, tx + (tx < 0 ? -1.35 : 1.35), -1.05, -400, false)); // third rail
}
// sleepers, instanced + recycled
const SLEEPERS = 260;
const sleeperMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(2.5, 0.14, 0.55), M.sleeper, SLEEPERS * 2);
sleeperMesh.receiveShadow = true; scene.add(sleeperMesh);
const dummy = new THREE.Object3D();
// roads beside the line
for (const rx of [-13.5, 13.5]) scene.add(box(5.5, 0.06, 1400, M.road, rx, -1.56, -400, false));
// harbour strip on the right
const sea = new THREE.Mesh(new THREE.PlaneGeometry(260, 1400),
  new THREE.MeshStandardMaterial({ color: 0x3f8fb5, roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.92 }));
sea.rotation.x = -Math.PI / 2; sea.position.set(190, -1.9, -400); scene.add(sea);

// paper hills + clouds backdrop
const hills = new THREE.Group(); scene.add(hills);
for (let i = 0; i < 14; i++) {
  const h = new THREE.Mesh(new THREE.ConeGeometry(rand(60, 130), rand(38, 85), 7), i % 2 ? M.hill : M.hill2);
  h.position.set(i % 2 ? rand(-260, -150) : rand(150, 260), 8, -i * 130 - 60);
  h.scale.z = 0.55; hills.add(h);
}
const clouds = [];
for (let i = 0; i < 22; i++) {
  const g = new THREE.Group();
  for (let j = 0; j < 4; j++) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(rand(4, 9), 10, 8), M.cloud);
    s.scale.y = 0.42; s.position.set(j * rand(4, 7) - 8, rand(-1, 1), rand(-2, 2)); g.add(s);
  }
  g.position.set(rand(-220, 220), rand(55, 105), rand(-800, 60));
  scene.add(g); clouds.push(g);
}
const sunBall = new THREE.Mesh(new THREE.SphereGeometry(16, 20, 16),
  new THREE.MeshBasicMaterial({ color: 0xffdf8a, fog: false }));
scene.add(sunBall);
const moonBall = new THREE.Mesh(new THREE.SphereGeometry(10, 20, 16),
  new THREE.MeshBasicMaterial({ color: 0xe8eef7, fog: false }));
scene.add(moonBall);

// ---------- papercraft buildings ----------
const buildings = [];
const roofMats = [0xb25a46, 0x5f7d8c, 0x8c6a4a, 0x6d7f5e, 0x9a5a68].map(c => paperMat(c));
function makeBuilding() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), pick(facadeMats));
  body.castShadow = true; body.receiveShadow = true; g.add(body);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.78, 0.32, 4), pick(roofMats));
  roof.rotation.y = Math.PI / 4; roof.castShadow = true; g.add(roof);
  const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.002, 1.002, 1.002)),
    new THREE.LineBasicMaterial({ color: 0xfffaf0, transparent: true, opacity: 0.5 }));
  g.add(edge);
  g.userData = { body, roof, edge, s: 0 };
  scene.add(g); buildings.push(g);
  return g;
}
function placeBuilding(g, s) {
  const side = rng() < 0.5 ? -1 : 1;
  const w = rand(11, 20), h = rand(13, 46), d = rand(11, 18);
  const x = side * rand(24, 58);
  g.position.set(x, -1.6, 0);
  g.userData.body.scale.set(w, h, d); g.userData.body.position.y = h / 2;
  g.userData.body.material = pick(facadeMats);
  g.userData.roof.scale.set(w, rand(4, 8), d); g.userData.roof.position.y = h + g.userData.roof.scale.y * 0.16;
  g.userData.edge.scale.set(w, h, d); g.userData.edge.position.y = h / 2;
  g.rotation.y = rand(-0.06, 0.06);
  g.userData.s = s;
}
for (let i = 0; i < 76; i++) placeBuilding(makeBuilding(), -60 + i * 24 + rand(0, 12));
// paper trees + lamps
const trees = [];
for (let i = 0; i < 60; i++) {
  const g = new THREE.Group();
  g.add(box(0.35, 2.6, 0.35, M.trunk, 0, 1.3, 0));
  const top = new THREE.Mesh(new THREE.ConeGeometry(rand(1.5, 2.3), rand(3.2, 5), 8), rng() < 0.5 ? M.leaf : M.leaf2);
  top.position.y = rand(4.2, 5.4); top.castShadow = true; g.add(top);
  g.userData.s = -40 + i * 30 + rand(0, 14);
  g.position.x = (i % 2 ? -1 : 1) * rand(10.5, 12.5);
  g.position.y = -1.6;
  scene.add(g); trees.push(g);
}
const lamps = [];
const lampGlowMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0 });
for (let i = 0; i < 36; i++) {
  const g = new THREE.Group();
  g.add(box(0.18, 5.6, 0.18, M.dark, 0, 2.8, 0));
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 8), lampGlowMat);
  bulb.position.y = 5.7; g.add(bulb);
  g.userData.s = i * 55;
  g.position.set(i % 2 ? -9.6 : 9.6, -1.6, 0);
  scene.add(g); lamps.push(g);
}

// ---------- cartoon train ----------
const trainSideTex = canvasTexture(1024, 256, (c, w, h) => {
  c.fillStyle = '#f4f6f8'; c.fillRect(0, 0, w, h);
  c.fillStyle = '#c8102e'; c.fillRect(0, 178, w, 34);
  c.fillStyle = '#20384c';
  for (let i = 0; i < 7; i++) { c.beginPath(); c.roundRect(36 + i * 140, 52, 104, 92, 18); c.fill(); }
  c.fillStyle = 'rgba(255,255,255,.35)';
  for (let i = 0; i < 7; i++) c.fillRect(48 + i * 140, 60, 34, 76);
});
const trainFrontTex = canvasTexture(512, 512, (c, w, h) => {
  c.fillStyle = '#f4f6f8'; c.fillRect(0, 0, w, h);
  c.fillStyle = '#c8102e'; c.fillRect(0, 380, w, 60);
  c.fillStyle = '#16283c'; c.beginPath(); c.roundRect(56, 90, 400, 190, 46); c.fill();
  c.fillStyle = 'rgba(255,255,255,.4)'; c.beginPath(); c.roundRect(84, 108, 120, 150, 30); c.fill();
  c.fillStyle = '#ffd166';
  for (const x of [96, 416]) { c.beginPath(); c.arc(x, 340, 30, 0, 7); c.fill(); }
  c.fillStyle = '#c8102e'; c.font = 'bold 54px sans-serif'; c.textAlign = 'center';
  c.fillText('MTR', 256, 66);
});
function makeCar(isFront, isBack) {
  const g = new THREE.Group();
  const sideMat = new THREE.MeshStandardMaterial({ map: trainSideTex, roughness: 0.55 });
  const frontMat = new THREE.MeshStandardMaterial({ map: trainFrontTex, roughness: 0.55 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(3.1, 3.1, 19),
    [sideMat, sideMat, M.white, M.dark, isBack ? frontMat : M.white, isFront ? frontMat : M.white]);
  body.position.y = 1.75; body.castShadow = true; g.add(body);
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(1.62, 1.62, 18.6, 14, 1, false, 0, Math.PI), M.white);
  roof.rotation.z = Math.PI / 2; roof.rotation.y = Math.PI / 2;
  roof.scale.set(1, 1, 0.34); roof.position.y = 3.28; roof.castShadow = true; g.add(roof);
  const replaceable = [];
  const podA = box(2.2, 0.5, 5.5, paperMat(0xd9dee4), 0, 3.55, -3);
  const podB = box(2.2, 0.5, 5.5, paperMat(0xd9dee4), 0, 3.55, 3.5);
  g.add(podA, podB); replaceable.push(podA, podB);
  for (const bz of [-6.8, 6.8]) {
    const bogieBox = box(2.5, 0.7, 3.4, M.dark, 0, 0.05, bz);
    g.add(bogieBox); replaceable.push(bogieBox);
    for (const wx of [-0.78, 0.78]) for (const wz of [-1.1, 1.1]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.18, 14), M.dark);
      wheel.rotation.z = Math.PI / 2; wheel.position.set(wx, -0.42, bz + wz); g.add(wheel);
      replaceable.push(wheel);
    }
  }
  g.userData.replaceable = replaceable;
  g.userData.isFront = isFront; g.userData.isBack = isBack;
  // sliding doors on both sides (animated on platform side)
  const doors = [];
  for (const sx of [-1.57, 1.57]) for (const dz of [-5.5, 0, 5.5]) {
    const dg = new THREE.Group();
    const p1 = box(0.08, 2.15, 0.72, paperMat(0xe8edf2), 0, 0, -0.37);
    const p2 = box(0.08, 2.15, 0.72, paperMat(0xe8edf2), 0, 0, 0.37);
    const win1 = box(0.1, 0.85, 0.5, M.glass, 0, 0.42, -0.37, false);
    const win2 = box(0.1, 0.85, 0.5, M.glass, 0, 0.42, 0.37, false);
    dg.add(p1, p2, win1, win2);
    dg.position.set(sx, 1.55, dz);
    dg.userData = { p1, p2, win1, win2, side: Math.sign(sx) };
    g.add(dg); doors.push(dg);
  }
  g.userData.doors = doors;
  return g;
}
function makeTrain(cars = 4) {
  const g = new THREE.Group(); const carList = [];
  for (let i = 0; i < cars; i++) {
    const car = makeCar(i === 0, i === cars - 1);
    car.position.z = i * 20.2;
    g.add(car); carList.push(car);
  }
  g.userData.cars = carList;
  return g;
}
const playerTrain = makeTrain(4);
playerTrain.position.set(PLAYER_X, 0, -9.5); // front face near z=-19
scene.add(playerTrain);
const FRONT_Z = -19;

// cab interior (visible in cab view)
const cab = new THREE.Group();
{
  const dash = box(2.9, 0.55, 0.8, paperMat(0x33404f), 0, 1.32, -0.45); cab.add(dash);
  cab.add(box(2.9, 0.14, 1.0, paperMat(0x46566a), 0, 1.66, -0.5));
  for (const px of [-1.5, 1.5]) cab.add(box(0.1, 2.2, 0.16, M.dark, px, 2.6, -0.85));
  cab.add(box(3.1, 0.18, 0.16, M.dark, 0, 3.72, -0.85));
  cab.add(box(0.07, 2.0, 0.12, M.dark, 0, 2.62, -0.85));
  const screenTex = canvasTexture(256, 160, (c, w, h) => {
    c.fillStyle = '#0a1a26'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#37e08b'; c.font = 'bold 30px monospace';
    c.fillText('ATO READY', 22, 52); c.fillStyle = '#ffd166'; c.fillText('80 km/h', 22, 100);
    c.fillStyle = '#7fd4ff'; c.fillText('DOORS OK', 22, 140);
  });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.39),
    new THREE.MeshBasicMaterial({ map: screenTex }));
  screen.position.set(-0.72, 1.92, -0.68); screen.rotation.x = -0.32; cab.add(screen);
  const lever = box(0.08, 0.5, 0.08, M.red, 0.78, 1.95, -0.42); lever.rotation.x = -0.4; cab.add(lever);
  cab.add(new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), M.red)).children;
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), M.red);
  knob.position.set(0.78, 2.2, -0.52); knob.scale.setScalar(0.75); cab.add(knob);
  cab.position.set(PLAYER_X, 0, FRONT_Z + 0.55);
  scene.add(cab);
}
// passenger interior (car 2 + car 1 ahead, so cabin camera looks toward the cab/front)
const interior = new THREE.Group();
const interiorDoors = [];
{
  const adTex = canvasTexture(1024, 128, (c, w, h) => {
    c.fillStyle = '#fff7e6'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#c8102e'; c.font = 'bold 62px sans-serif'; c.textAlign = 'center';
    c.fillText('請讓座予有需要乘客 · Please offer your seat', w / 2, 84);
  });
  const poleMat = new THREE.MeshStandardMaterial({ color: 0xc8d2da, metalness: 0.8, roughness: 0.3 });
  for (const cz of [0, -20.2]) { // this car, then the car ahead toward the front
    interior.add(box(2.9, 0.1, 18.5, paperMat(0x9aa4ae), 0, 0.32, cz, false));
    interior.add(box(2.9, 0.12, 18.5, M.white, 0, 3.3, cz, false));
    for (const lx of [-0.7, 0.7])
      interior.add(box(0.34, 0.05, 16.5, new THREE.MeshBasicMaterial({ color: 0xfff3d0 }), lx, 3.22, cz, false));
    for (const sx of [-1.45, 1.45]) {
      interior.add(box(0.1, 0.95, 18.5, paperMat(0xeef1f4), sx, 0.85, cz, false));
      interior.add(box(0.1, 0.7, 18.5, paperMat(0xeef1f4), sx, 2.95, cz, false));
      for (let i = 0; i < 7; i++) interior.add(box(0.1, 1.35, 0.42, paperMat(0xeef1f4), sx, 1.98, cz - 8.4 + i * 2.8, false));
      interior.add(box(0.62, 0.16, 16.5, paperMat(0x3f7fbf), sx * 0.78, 0.92, cz, false));
      interior.add(box(0.14, 0.85, 16.5, paperMat(0x356da6), sx * 0.97, 1.4, cz, false));
      const ad = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.05), new THREE.MeshBasicMaterial({ map: adTex }));
      ad.position.set(sx * 0.95, 2.72, cz); ad.rotation.y = sx < 0 ? Math.PI / 2 : -Math.PI / 2;
      interior.add(ad);
    }
    for (let i = 0; i < 6; i++) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.9, 8), poleMat);
      pole.position.set(0, 1.85, cz - 7.5 + i * 3); interior.add(pole);
    }
    for (let i = 0; i < 8; i++) for (const hx of [-0.55, 0.55]) {
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.022, 6, 14), paperMat(0xc8102e));
      strap.position.set(hx, 2.78, cz - 7 + i * 2); interior.add(strap);
      interior.add(box(0.03, 0.34, 0.03, M.dark, hx, 3.02, cz - 7 + i * 2, false));
    }
    // sliding doors on platform side (animated, boarding visible from cabin)
    for (const dz of [-5.5, 0, 5.5]) {
      const dg = new THREE.Group();
      const p1 = box(0.07, 2.15, 0.72, paperMat(0xe8edf2), 0, 0, -0.37, false);
      const p2 = box(0.07, 2.15, 0.72, paperMat(0xe8edf2), 0, 0, 0.37, false);
      const win1 = box(0.09, 0.85, 0.5, M.glass, 0, 0.42, -0.37, false);
      const win2 = box(0.09, 0.85, 0.5, M.glass, 0, 0.42, 0.37, false);
      dg.add(p1, p2, win1, win2);
      dg.position.set(-1.42, 1.55, cz + dz);
      dg.userData = { p1, p2, win1, win2 };
      interior.add(dg); interiorDoors.push(dg);
    }
    // gangway bellows frame at the front end of each car
    for (const [w2, h2, x2, y2] of [[0.34, 3.0, -1.3, 1.85], [0.34, 3.0, 1.3, 1.85], [2.9, 0.4, 0, 3.18]])
      interior.add(box(w2, h2, 0.3, paperMat(0x4a5566), x2, y2, cz - 9.35, false));
  }
  // cab bulkhead with a big window: track ahead visible from the cabin
  const bz = -29.55;
  interior.add(box(0.85, 3.3, 0.16, paperMat(0xdfe6ec), -1.05, 1.85, bz, false));
  interior.add(box(0.85, 3.3, 0.16, paperMat(0xdfe6ec), 1.05, 1.85, bz, false));
  interior.add(box(1.3, 1.45, 0.16, paperMat(0xdfe6ec), 0, 1.05, bz, false));
  interior.add(box(1.3, 0.55, 0.16, paperMat(0xdfe6ec), 0, 3.05, bz, false));
  const cabWin = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.05),
    new THREE.MeshStandardMaterial({ color: 0xbfe0f2, transparent: true, opacity: 0.18, roughness: 0.1 }));
  cabWin.position.set(0, 2.28, bz); interior.add(cabWin);
  interior.add(box(1.7, 0.5, 0.5, paperMat(0x33404f), 0, 1.55, bz - 0.55, false));
  const driverHead = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), paperMat(0xe8b48c));
  driverHead.position.set(0.45, 2.18, bz - 0.5); interior.add(driverHead);
  interior.add(box(0.55, 0.75, 0.35, paperMat(0x2e4a6b), 0.45, 1.62, bz - 0.5, false));
  const destTex = canvasTexture(512, 96, (c, w, h) => {
    c.fillStyle = '#16283c'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#ffd166'; c.font = 'bold 52px sans-serif'; c.textAlign = 'center';
    c.fillText('往柴灣  Chai Wan', w / 2, 64);
  });
  const dest = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.32), new THREE.MeshBasicMaterial({ map: destTex }));
  dest.position.set(0, 3.05, bz + 0.1); interior.add(dest);
  for (const lz of [0, -20.2]) {
    const pl = new THREE.PointLight(0xfff1d6, 14, 17, 1.6);
    pl.position.set(0, 2.95, lz); interior.add(pl);
  }
  interior.position.set(PLAYER_X, 0, -9.5 + 20.2);
  interior.visible = false;
  scene.add(interior);
}

// ---------- passengers ----------
const SKIN = [0xf2c9a0, 0xe8b48c, 0xd99e72, 0xf6d7b8];
const CLOTHES = [0xe85d75, 0x3f7fbf, 0x37b58a, 0xf2b134, 0x8e6cc8, 0x4a4e69, 0xe07a3f, 0x5aa9c9, 0xc94f4f, 0x6a994e];
function makePerson() {
  const g = new THREE.Group();
  const cloth = paperMat(pick(CLOTHES)), skin = paperMat(pick(SKIN));
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.62, 4, 10), cloth);
  body.position.y = 0.95; body.castShadow = true; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 14, 12), skin);
  head.position.y = 1.72; head.castShadow = true; g.add(head);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.285, 14, 10, 0, Math.PI * 2, 0, 1.65),
    paperMat(pick([0x2b2118, 0x4a3520, 0x777777, 0x1c1c22])));
  hair.position.y = 1.76; g.add(hair);
  for (const ex of [-0.1, 0.1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), M.dark);
    eye.position.set(ex, 1.74, -0.245); g.add(eye);
  }
  const legL = box(0.17, 0.55, 0.2, paperMat(pick([0x3a4256, 0x5a4632, 0x2e4a3e])), -0.13, 0.28, 0);
  const legR = box(0.17, 0.55, 0.2, legL.material, 0.13, 0.28, 0);
  g.add(legL, legR);
  if (rng() < 0.5) g.add(box(0.42, 0.55, 0.2, paperMat(pick(CLOTHES)), 0, 1.08, 0.34)); // backpack
  g.userData = { legL, legR, body, phase: rand(0, 6.28) };
  const sc = rand(0.82, 1.05); g.scale.setScalar(sc);
  return g;
}
function animatePerson(p, t, walking) {
  const u = p.userData;
  if (walking) {
    const sw = Math.sin(t * 9 + u.phase) * 0.55;
    u.legL.rotation.x = sw; u.legR.rotation.x = -sw;
    p.position.y = (u.baseY || 0) + Math.abs(Math.sin(t * 9 + u.phase)) * 0.06;
  } else {
    u.legL.rotation.x *= 0.8; u.legR.rotation.x *= 0.8;
    p.position.y = (u.baseY || 0) + Math.sin(t * 1.6 + u.phase) * 0.015;
  }
}
// ---------- cabin passengers (move: board, alight, stand before station, shift seats) ----------
const DOOR_Z = [-5.5, 0, 5.5];
const cabinPeople = [];
function cabinSeat(i) {
  const side = i % 2 ? -1 : 1;
  const car = i >= 12 ? -20.2 : 0; // some passengers in the car ahead
  return { side, x: side * 1.08, z: car - 7 + Math.floor((i % 12) / 2) * 2.9 + rand(-0.5, 0.5) };
}
for (let i = 0; i < 26; i++) {
  const p = makePerson();
  const seat = cabinSeat(i);
  p.userData.seat = seat;
  p.userData.baseY = 0.42;
  p.userData.state = i < 16 ? 'seated' : 'away'; // 10 spare bodies for boarders
  p.userData.queue = [];
  p.userData.delay = 0;
  p.userData.shiftT = rand(6, 26);
  p.position.set(seat.x, 0.42, seat.z);
  p.rotation.y = seat.side < 0 ? -Math.PI / 2 : Math.PI / 2;
  p.userData.legL.rotation.x = -1.35; p.userData.legR.rotation.x = -1.35;
  p.visible = i < 16;
  interior.add(p); cabinPeople.push(p);
}
const seated = cabinPeople; // legacy name
function faceDir(p, dx, dz) { if (dx || dz) p.rotation.y = Math.atan2(-dx, -dz); }
function sitDown(p) {
  const u = p.userData, seat = u.seat;
  u.state = 'seated'; u.baseY = 0.42;
  p.position.set(seat.x, 0.42, seat.z);
  p.rotation.y = seat.side < 0 ? -Math.PI / 2 : Math.PI / 2;
  u.legL.rotation.x = -1.35; u.legR.rotation.x = -1.35;
  u.shiftT = rand(10, 30);
}
function walkTo(p, points, onDone) {
  const u = p.userData;
  u.queue = points.slice();
  u.onDone = onDone || null;
  u.state = 'walk';
  u.baseY = 0.37;
  u.legL.rotation.x = 0; u.legR.rotation.x = 0;
}
function nearestDoorZ(z) {
  const local = ((z + 20.2) % 20.2 + 20.2) % 20.2 - 10.1; // within a car
  let best = DOOR_Z[0];
  for (const d of DOOR_Z) if (Math.abs(d - local) < Math.abs(best - local)) best = d;
  return z - local + best;
}
function updateCabinPeople(dt, t) {
  const distToStation = nextStationS() - G.s;
  for (const p of cabinPeople) {
    const u = p.userData;
    if (!p.visible) continue;
    if (u.delay > 0) { u.delay -= dt; animatePerson(p, t, false); continue; }
    if (u.state === 'walk' && u.queue.length) {
      const target = u.queue[0];
      const dx = target.x - p.position.x, dz = target.z - p.position.z;
      const d = Math.hypot(dx, dz);
      const step = dt * (u.speed || 1.25);
      if (d <= Math.max(step, 0.05)) {
        p.position.x = target.x; p.position.z = target.z;
        u.queue.shift();
        if (!u.queue.length) {
          const cb = u.onDone; u.onDone = null;
          if (cb) cb(); else u.state = 'stand';
        }
      } else {
        p.position.x += dx / d * step; p.position.z += dz / d * step;
        faceDir(p, dx, dz);
        animatePerson(p, t, true);
      }
      continue;
    }
    if (u.state === 'seated') {
      // occasional shift / look around
      u.shiftT -= dt;
      p.rotation.y = (u.seat.side < 0 ? -Math.PI / 2 : Math.PI / 2) + Math.sin(t * 0.7 + u.phase) * 0.16;
      p.position.y = u.baseY + Math.sin(t * 1.6 + u.phase) * 0.012;
      // stand up and head for the door as the station approaches
      if (G.started && !G.doorsOpen && distToStation < 330 && distToStation > 60 && G.speed > 2
          && cabinPeople.filter(q => q.userData.state === 'prep').length < 5
          && rng() < dt * 0.25) {
        const dz = nearestDoorZ(p.position.z);
        u.state = 'prep';
        walkTo(p, [
          { x: u.seat.side * 0.45, z: p.position.z },
          { x: -0.45, z: dz + rand(-0.7, 0.7) },
        ], () => { u.state = 'prep'; faceDir(p, -1, 0); });
      } else if (u.shiftT < 0 && G.speed > 3 && rng() < dt * 0.2) {
        // stretch legs: stand at a pole briefly, then sit back down
        const home = { x: p.position.x, z: p.position.z };
        walkTo(p, [{ x: u.seat.side * 0.42, z: Math.min(6.4, p.position.z + rand(-1.2, 1.2)) }], () => {
          u.state = 'stand'; u.shiftT = rand(4, 8);
          u.returnHome = home;
        });
      }
    } else if (u.state === 'stand') {
      animatePerson(p, t, false);
      p.position.y = u.baseY + Math.sin(t * 1.6 + u.phase) * 0.012;
      if (u.returnHome) {
        u.shiftT -= dt;
        if (u.shiftT < 0) {
          const home = u.returnHome; u.returnHome = null;
          walkTo(p, [{ x: home.x, z: home.z }], () => sitDown(p));
        }
      }
    } else if (u.state === 'prep') {
      animatePerson(p, t, false);
      p.position.y = u.baseY + Math.sin(t * 1.6 + u.phase) * 0.012;
      faceDir(p, -1, 0);
    }
  }
}
function cabinPassengerFlow() {
  // alighting: prep passengers first, then a few seated/standing
  const alighters = cabinPeople.filter(p => p.visible && p.userData.state === 'prep');
  for (const p of cabinPeople) {
    if (alighters.length >= 6) break;
    if (p.visible && (p.userData.state === 'seated' || p.userData.state === 'stand')
        && !p.userData.returnHome) alighters.push(p);
  }
  alighters.slice(0, 6).forEach((p, i) => {
    const dz = nearestDoorZ(p.position.z);
    p.userData.delay = i * 0.45;
    p.userData.speed = 1.35;
    walkTo(p, [
      { x: -0.45, z: dz + rand(-0.5, 0.5) },
      { x: -1.75, z: dz },
    ], () => { p.visible = false; p.userData.state = 'away'; });
  });
  // boarding: spare bodies enter through the doors, find a seat or stand at a pole
  const spares = cabinPeople.filter(p => !p.visible || p.userData.state === 'away');
  spares.slice(0, 7).forEach((p, i) => {
    const dz = DOOR_Z[i % 3] + (i >= 6 ? -20.2 : 0);
    p.visible = true;
    p.position.set(-1.75, 0.37, dz);
    p.userData.delay = 0.8 + i * 0.55;
    p.userData.speed = 1.25;
    const seat = cabinSeat(cabinPeople.indexOf(p));
    p.userData.seat = seat;
    if (i < 5) {
      walkTo(p, [
        { x: -0.45, z: dz },
        { x: seat.side * 0.45, z: seat.z },
        { x: seat.x, z: seat.z },
      ], () => sitDown(p));
    } else {
      walkTo(p, [
        { x: -0.45, z: dz },
        { x: 0.42, z: Math.min(6.4, dz + rand(1.5, 3)) },
      ], () => { p.userData.state = 'stand'; faceDir(p, 0, -1); });
    }
  });
}

// ---------- stations ----------
function stationSignTexture(name, idx) {
  return canvasTexture(1024, 256, (c, w, h) => {
    c.fillStyle = '#f7f4ec'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#c8102e'; c.fillRect(0, 0, w, 34);
    c.fillStyle = '#22303f'; c.font = 'bold 118px sans-serif'; c.textAlign = 'center';
    c.fillText(name, w / 2, 168);
    c.font = '44px sans-serif'; c.fillStyle = '#66788c';
    c.fillText(`港島綫 · Island Line`, w / 2, 228);
    c.fillStyle = '#c8102e'; c.beginPath(); c.arc(84, 140, 46, 0, 7); c.fill();
    c.fillStyle = '#fff'; c.font = 'bold 52px sans-serif'; c.fillText(String(idx + 1), 84, 158);
  });
}
function makeStation() {
  const g = new THREE.Group();
  const platform = box(4.6, 1.15, 175, M.platform, -7.6, -0.55, 0); g.add(platform);
  g.add(box(0.55, 0.06, 175, M.platformEdge, -5.55, 0.05, 0, false));
  g.add(box(0.3, 0.06, 175, M.white, -6.25, 0.05, 0, false));
  // canopy: folded paper roof
  const canopy = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 170, 12, 1, true, Math.PI * 1.08, Math.PI * 0.84),
    paperMat(0x7fb0bd, { side: THREE.DoubleSide }));
  canopy.rotation.x = Math.PI / 2; canopy.scale.set(1, 1, 0.32);
  canopy.position.set(-7.6, 4.6, 0); canopy.castShadow = true; g.add(canopy);
  for (let i = 0; i < 9; i++) g.add(box(0.28, 4.4, 0.28, M.dark, -9.4, 2.2, -76 + i * 19));
  // back wall with ads
  g.add(box(0.3, 3.4, 175, paperMat(0xe6dfd0), -10.1, 1.7, 0));
  const adCols = ['#e85d75', '#3f7fbf', '#37b58a', '#f2b134'];
  const adWords = ['茶餐廳', '新樓盤', '手機優惠', '旅行團', '補習社', '燒味飯'];
  for (let i = 0; i < 6; i++) {
    const t = canvasTexture(256, 340, (c, w, h) => {
      c.fillStyle = adCols[i % 4]; c.fillRect(0, 0, w, h);
      c.fillStyle = '#fff'; c.font = 'bold 64px sans-serif'; c.textAlign = 'center';
      c.fillText(adWords[i], w / 2, 150);
      c.font = '34px sans-serif'; c.fillText('即刻嚟睇！', w / 2, 230);
    });
    const ad = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 3.4), new THREE.MeshBasicMaterial({ map: t }));
    ad.position.set(-9.92, 1.85, -62 + i * 25); ad.rotation.y = Math.PI / 2; g.add(ad);
  }
  const benchFallback = [], benchSpots = [];
  for (let i = 0; i < 7; i++) { // benches + vending
    const b1 = box(0.7, 0.14, 3.4, paperMat(0x8a6a4a), -9.2, 0.62, -60 + i * 20);
    const b2 = box(0.7, 0.55, 0.16, M.dark, -9.2, 0.3, -61.4 + i * 20);
    const b3 = box(0.7, 0.55, 0.16, M.dark, -9.2, 0.3, -58.6 + i * 20);
    g.add(b1, b2, b3); benchFallback.push(b1, b2, b3);
    benchSpots.push(-60 + i * 20);
  }
  const vendingFallback = box(1.1, 2.1, 1.4, paperMat(0xc8102e), -9.4, 1.05, 34);
  g.add(vendingFallback);
  // hanging sign (texture swapped per station)
  const sign = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.5, 6.4),
    [M.white, M.white, M.white, M.white, M.white, M.white]);
  sign.position.set(-7.4, 3.5, 0); g.add(sign);
  const signFace = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1.5), new THREE.MeshBasicMaterial());
  signFace.position.set(-7.28, 3.5, 0); signFace.rotation.y = Math.PI / 2; g.add(signFace);
  const signFace2 = signFace.clone(); signFace2.position.x = -7.52; signFace2.rotation.y = -Math.PI / 2; g.add(signFace2);
  // stop mark board
  const stopTex = canvasTexture(256, 256, (c, w, h) => {
    c.fillStyle = '#22303f'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#ffd166'; c.font = 'bold 92px sans-serif'; c.textAlign = 'center';
    c.fillText('停', w / 2, 118); c.font = 'bold 44px sans-serif'; c.fillText('STOP', w / 2, 196);
  });
  const stopBoard = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), new THREE.MeshBasicMaterial({ map: stopTex }));
  stopBoard.position.set(-5.9, 2.1, -19); stopBoard.rotation.y = Math.PI / 2; g.add(stopBoard);
  g.add(box(0.14, 2.4, 0.14, M.dark, -5.9, 0.9, -19));
  // waiting passengers
  const people = [];
  for (let i = 0; i < 20; i++) {
    const p = makePerson();
    p.position.set(rand(-8.9, -6.4), 0.03, rand(-52, 42));
    p.rotation.y = Math.PI / 2 + rand(-0.4, 0.4);
    p.userData.home = p.position.clone();
    p.userData.state = 'wait';
    g.add(p); people.push(p);
  }
  g.userData = { signFace, signFace2, people, idx: -1, benchFallback, benchSpots, vendingFallback };
  scene.add(g);
  return g;
}
const stationPool = [makeStation(), makeStation(), makeStation()];
function assignStation(g, idx) {
  if (g.userData.idx === idx) return;
  g.userData.idx = idx;
  const name = STATIONS[((idx % STATIONS.length) + STATIONS.length) % STATIONS.length];
  const tex = stationSignTexture(name, ((idx % STATIONS.length) + STATIONS.length) % STATIONS.length);
  g.userData.signFace.material.map = tex; g.userData.signFace.material.needsUpdate = true;
  g.userData.signFace2.material = g.userData.signFace.material;
  for (const p of g.userData.people) {
    p.visible = true; p.userData.state = 'wait';
    p.position.copy(p.userData.home); p.rotation.y = Math.PI / 2;
  }
}

// ---------- signals ----------
const signals = [];
function makeSignal() {
  const g = new THREE.Group();
  const postFallback = box(0.16, 3.6, 0.16, M.dark, 0, 1.8, 0);
  const headFallback = box(0.62, 1.5, 0.4, M.dark, 0, 4.1, 0);
  g.add(postFallback, headFallback);
  const mk = (y, color) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(0.19, 16),
      new THREE.MeshBasicMaterial({ color: 0x222222 }));
    m.position.set(0, y, 0.27); m.userData.on = color; g.add(m); return m;
  };
  g.userData = { red: mk(4.98, 0xff3b30), amber: mk(4.45, 0xffb020), green: mk(3.92, 0x2ecc71), s: 0, fallback: [postFallback, headFallback] };
  g.position.set(-6.1, -1.1, 0);
  scene.add(g); signals.push(g); return g;
}
for (let i = 0; i < 6; i++) { const s = makeSignal(); s.userData.s = 300 + i * 300; }
function setSignal(g, aspect) {
  for (const k of ['red', 'amber', 'green'])
    g.userData[k].material.color.setHex(k === aspect ? g.userData[k].userData.on : 0x222222);
}

// ---------- oncoming trains ----------
const oncoming = [];
for (let i = 0; i < 2; i++) {
  const t = makeTrain(4);
  t.rotation.y = Math.PI;
  t.position.set(ONCOMING_X, 0, -1400);
  t.userData.s = -1e9; t.userData.speed = 19;
  scene.add(t); oncoming.push(t);
}

// ---------- Sculta models (uncompressed GLB, procedural fallback stays until loaded) ----------
{
  const gltfLoader = new GLTFLoader(manager);
  const prep = (obj) => obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const loadModel = (name) => new Promise((resolve) => {
    gltfLoader.load(`models/${name}.glb`, (g) => { prep(g.scene); resolve(g.scene); },
      undefined, () => resolve(null));
  });
  Promise.all(['train-front', 'car-detail', 'bogie', 'bench', 'vending', 'signal'].map(loadModel))
    .then(([front, detail, bogie, bench, vending, signal]) => {
      const allTrains = [playerTrain, ...oncoming];
      for (const train of allTrains) {
        for (const car of train.userData.cars || []) {
          if (detail) {
            const d = detail.clone(true);
            d.rotation.y = Math.PI; // Sculta +y length -> game -z front
            car.add(d);
          }
          if (bogie) for (const bz of [-6.8, 6.8]) {
            const b = bogie.clone(true);
            b.position.set(0, -0.24, bz);
            car.add(b);
          }
          if ((detail || bogie) && car.userData.replaceable)
            for (const m of car.userData.replaceable) m.visible = false;
          if (front && car.userData.isFront) {
            const f = front.clone(true);
            f.rotation.y = Math.PI;
            f.position.set(0, -0.05, -9.45);
            car.add(f);
          }
          if (front && car.userData.isBack) {
            const f = front.clone(true);
            f.position.set(0, -0.05, 9.45);
            car.add(f);
          }
        }
      }
      for (const st of stationPool) {
        if (bench) {
          for (const z of st.userData.benchSpots) {
            const b = bench.clone(true);
            b.position.set(-9.2, 0.03, z);
            st.add(b);
          }
          for (const m of st.userData.benchFallback) m.visible = false;
        }
        if (vending) {
          const v = vending.clone(true);
          v.position.set(-9.4, 0.03, 34);
          st.add(v);
          st.userData.vendingFallback.visible = false;
        }
      }
      if (signal) for (const sig of signals) {
        const m = signal.clone(true);
        m.rotation.y = Math.PI;
        sig.add(m);
        for (const f of sig.userData.fallback) f.visible = false;
      }
      window.__scultaLoaded = [front, detail, bogie, bench, vending, signal].filter(Boolean).length;
    });
}

// road cars (cartoon, papercraft street)
const roadCars = [];
for (let i = 0; i < 14; i++) {
  const g = new THREE.Group();
  const col = pick(CLOTHES);
  g.add(box(1.8, 0.62, 4.1, paperMat(col), 0, 0.55, 0));
  g.add(box(1.6, 0.58, 2.1, M.glass, 0, 1.12, -0.15));
  for (const wx of [-0.82, 0.82]) for (const wz of [-1.35, 1.35]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.2, 12), M.dark);
    w.rotation.z = Math.PI / 2; w.position.set(wx, 0.36, wz); g.add(w);
  }
  const side = i % 2 ? -1 : 1;
  g.userData = { s: rand(-100, 900), speed: rand(7, 13) * (side < 0 ? 1 : -1), x: side * 13.5 + rand(-1.2, 1.2) };
  if (side > 0) g.rotation.y = Math.PI;
  g.position.y = -1.55;
  scene.add(g); roadCars.push(g);
}
// rain
const RAIN_MAX = 2600;
const rainGeo = new THREE.BufferGeometry();
const rainPos = new Float32Array(RAIN_MAX * 3);
for (let i = 0; i < RAIN_MAX; i++) {
  rainPos[i * 3] = rand(-45, 45); rainPos[i * 3 + 1] = rand(0, 42); rainPos[i * 3 + 2] = rand(-90, 25);
}
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
const rain = new THREE.Points(rainGeo, new THREE.PointsMaterial({
  color: 0xbfe0f2, size: 0.16, transparent: true, opacity: 0.75 }));
rain.visible = false; scene.add(rain);

// ---------- game state ----------
const audio = new TrainAudio();
const G = {
  started: false, s: 0, speed: 0, notch: 0, doorsOpen: false, doorAnim: 0,
  nextIdx: 1, scoredIdx: 0, score: Number(localStorage.getItem('mtr-driver-best') || 0) * 0,
  best: Number(localStorage.getItem('mtr-driver-best') || 0),
  cam: params.get('cam') || 'cab', auto: params.get('auto') === '1',
  timeOfDay: params.get('time') === 'night' ? 21.5 : params.get('time') === 'dusk' ? 18.4 : rand(7, 17),
  weather: WEATHERS.find(w => w.id === params.get('weather')) || pick(WEATHERS.slice(0, 3)),
  incident: null, incidentUntil: 0, nextIncidentAt: rand(40, 75), redSignalS: null, redUntil: 0,
  alarmLimit: false, doorFault: false, dwell: 0, quality: 'high', elapsed: 0,
  lastClickety: 0, overspeedWarned: 0, tracksideS: 260, passengerPhase: null,
};
if (params.get('speed')) G.speed = Number(params.get('speed')) / 3.6;
if (params.get('s')) { G.s = Number(params.get('s')); G.nextIdx = Math.floor(G.s / STATION_GAP) + 1; }
const CAMS = ['cab', 'chase', 'trackside', 'passenger'];
const look = { yaw: Number(params.get('yaw') || 0), pitch: Number(params.get('pitch') || 0) };
let snapCam = true;
const CAM_LABEL = { cab: '📷 駕駛室', chase: '📷 追蹤鏡頭', trackside: '📷 路邊鏡頭', passenger: '📷 乘客車廂' };
let msgTimer = 0;
function showMsg(text, dur = 3.2) {
  const el = $('msg'); el.textContent = text; el.style.opacity = 1;
  clearTimeout(msgTimer); msgTimer = setTimeout(() => el.style.opacity = 0, dur * 1000);
}
function showBanner(text, dur = 7) {
  const el = $('banner'); el.textContent = text; el.hidden = false;
  clearTimeout(showBanner.t); showBanner.t = setTimeout(() => el.hidden = true, dur * 1000);
}
function addScore(n, why) {
  G.score += n;
  if (why) showMsg(`${why} ${n >= 0 ? '+' : ''}${n} 分`);
  if (G.score > G.best) { G.best = G.score; localStorage.setItem('mtr-driver-best', String(G.best)); }
}
const nextStationS = () => stationPos(G.nextIdx);
const stationName = i => STATIONS[((i % STATIONS.length) + STATIONS.length) % STATIONS.length];

// ---------- input ----------
const keys = {};
addEventListener('keydown', e => {
  if (['ArrowUp', 'ArrowDown', ' '].includes(e.key)) e.preventDefault();
  keys[e.key.toLowerCase()] = true;
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === 'd') toggleDoors();
  if (k === 'c') cycleCam();
  if (k === 'a') toggleAuto();
  if (k === 'h') { audio.horn(); showMsg('📣 響號'); }
  if (k === 'm') toggleSound();
  if (k === 'q') cycleQuality();
});
addEventListener('keyup', e => keys[e.key.toLowerCase()] = false);
const touchHold = {};
document.querySelectorAll('.tbtn').forEach(btn => {
  const k = btn.dataset.k;
  const on = e => {
    e.preventDefault(); touchHold[k] = true;
    if (k === 'door') toggleDoors();
    if (k === 'cam') cycleCam();
    if (k === 'auto') toggleAuto();
    if (k === 'horn') audio.horn();
  };
  const off = e => { e.preventDefault(); touchHold[k] = false; };
  btn.addEventListener('pointerdown', on);
  btn.addEventListener('pointerup', off);
  btn.addEventListener('pointercancel', off);
  btn.addEventListener('pointerleave', off);
});
function cycleCam() {
  G.cam = CAMS[(CAMS.indexOf(G.cam) + 1) % CAMS.length];
  look.yaw = 0; look.pitch = 0; snapCam = true;
  applyCamVisibility();
  showMsg(CAM_LABEL[G.cam] + (G.cam === 'passenger' ? '（拖動望周圍，望向車頭）' : ''));
}
// drag to look around in cab / passenger cabin
{
  let dragging = null;
  canvas.addEventListener('pointerdown', e => {
    if (G.cam !== 'passenger' && G.cam !== 'cab') return;
    dragging = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (!dragging) return;
    look.yaw = Math.max(-1.0, Math.min(1.0, look.yaw + (e.clientX - dragging.x) * 0.005));
    look.pitch = Math.max(-0.32, Math.min(0.32, look.pitch - (e.clientY - dragging.y) * 0.004));
    dragging = { x: e.clientX, y: e.clientY };
  });
  const endDrag = () => { dragging = null; };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
}
function toggleAuto() {
  G.auto = !G.auto;
  showMsg(G.auto ? '🤖 自動駕駛開咗，佢會自己入站停車開門' : '🧑‍✈️ 轉返手動駕駛');
  audio.announceChime();
}
function toggleSound() {
  audio.setMuted(!audio.muted);
  $('btn-sound').textContent = audio.muted ? '🔇 靜音' : '🔊 聲音';
}
const QUALITIES = ['high', 'medium', 'low'];
function applyQuality() {
  const dpr = window.devicePixelRatio || 1;
  if (G.quality === 'high') { renderer.setPixelRatio(Math.min(dpr, 2)); renderer.shadowMap.enabled = true; sun.shadow.mapSize.set(2048, 2048); }
  if (G.quality === 'medium') { renderer.setPixelRatio(Math.min(dpr, 1.5)); renderer.shadowMap.enabled = true; sun.shadow.mapSize.set(1024, 1024); }
  if (G.quality === 'low') { renderer.setPixelRatio(1); renderer.shadowMap.enabled = false; }
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  scene.traverse(o => { if (o.material) o.material.needsUpdate = true; });
  $('btn-quality').textContent = '畫質：' + { high: '高', medium: '中', low: '低' }[G.quality];
  resize();
}
function cycleQuality() {
  G.quality = QUALITIES[(QUALITIES.indexOf(G.quality) + 1) % 3];
  applyQuality(); showMsg('畫質：' + G.quality);
}
$('btn-quality').onclick = cycleQuality;
$('btn-sound').onclick = toggleSound;
$('btn-weather').onclick = () => {
  G.weather = WEATHERS[(WEATHERS.indexOf(G.weather) + 1) % WEATHERS.length];
  G.timeOfDay = (G.timeOfDay + 3.5) % 24;
  showMsg(`天氣轉咗：${G.weather.label}`);
};
$('btn-help').onclick = () => showBanner('W加速 S剎車 Space緊急剎車｜D車門 C鏡頭 A自動駕駛 H響號｜入站停準「停」牌先開門｜車廂鏡頭拖動望周圍', 6);

function atStation() {
  const err = nextStationS() - G.s;               // + short, - over
  const prevErr = G.s - stationPos(G.nextIdx - 1);
  if (Math.abs(err) <= 48) return { idx: G.nextIdx, err };
  if (prevErr <= 48 && G.scoredIdx < G.nextIdx) return { idx: G.nextIdx - 1, err: -prevErr };
  return null;
}
function toggleDoors() {
  if (!G.started) return;
  if (!G.doorsOpen) {
    if (G.speed > 0.4) { showMsg('⚠️ 行緊車唔可以開門！'); return; }
    const st = atStation();
    if (!st) { showMsg('⚠️ 未到站，唔可以開門'); return; }
    G.doorsOpen = true; G.dwell = 0;
    audio.doorChime(); setTimeout(() => audio.doorSlide(), 350);
    const name = stationName(st.idx);
    showMsg(`🚪 ${name}站，車門開啟，乘客上落緊…`, 4);
    audio.speak(`${name}站到了，請小心月台空隙`);
    startPassengerFlow(st.idx);
    if (G.scoredIdx < st.idx) {
      G.scoredIdx = st.idx;
      const sc = stopScore(st.err);
      addScore(sc.points, `${name}站 ${sc.grade}（誤差 ${Math.abs(st.err).toFixed(1)} 米）`);
      G.alarmLimit = false;
      if (st.idx >= G.nextIdx) G.nextIdx = st.idx + 1;
    }
  } else {
    if (G.passengerPhase) { showMsg('⏳ 等乘客上落完先'); return; }
    if (G.doorFault) {
      G.doorFault = false;
      audio.alarm();
      showBanner('🚪 車門故障：有度門關唔實！再撳一次車門掣檢查。', 6);
      return;
    }
    G.doorsOpen = false;
    audio.doorCloseWarn(); setTimeout(() => audio.doorSlide(), 500);
    showMsg('🚪 車門關閉，可以開車');
    audio.speak('車門即將關閉，請勿衝門');
  }
}
function startPassengerFlow(idx) {
  cabinPassengerFlow();
  const g = stationPool.find(s => s.userData.idx === idx);
  if (!g) return;
  G.passengerPhase = { t: 0, station: g };
  const people = g.userData.people;
  people.forEach((p, i) => {
    if (i < 12) { p.userData.state = 'board'; p.userData.delay = i * 0.35; }
    else if (i < 17) { // alighting: start inside train door, walk onto platform
      p.userData.state = 'alight'; p.userData.delay = (i - 12) * 0.4;
      p.visible = true;
      p.position.set(-5.35, 0.03, -19 + 9.5 + (i - 12) * 20.2 * 0 + [-14, -6, 2, 10, 18][i - 12]);
      // z relative to station group: doors near stop mark
      p.position.z = [-24, -14, -4, 6, 16][i - 12];
      p.rotation.y = -Math.PI / 2;
    } else p.userData.state = 'wait';
  });
}
function updatePassengers(dt, t) {
  updateCabinPeople(dt, t);
  for (const g of stationPool)
    for (const p of g.userData.people)
      if (p.visible && p.userData.state === 'wait') animatePerson(p, t, false);
  const ph = G.passengerPhase;
  if (!ph) return;
  ph.t += dt;
  let active = false;
  for (const p of ph.station.userData.people) {
    const u = p.userData;
    if (u.state === 'board') {
      if (ph.t < u.delay) { active = true; continue; }
      const targetX = -5.3;
      if (p.position.x < targetX) {
        p.position.x += dt * 1.5; p.rotation.y = Math.PI / 2;
        animatePerson(p, t, true); active = true;
      } else { p.visible = false; u.state = 'gone'; }
    } else if (u.state === 'alight') {
      if (ph.t < u.delay) { active = true; continue; }
      if (p.position.x > -8.4) {
        p.position.x -= dt * 1.5; p.rotation.y = -Math.PI / 2;
        animatePerson(p, t, true); active = true;
      } else { u.state = 'wait'; p.rotation.y = Math.PI / 2; }
    }
  }
  if (!active && ph.t > 2) {
    G.passengerPhase = null;
    showMsg('✅ 乘客上落完成，撳 D 關門開車');
    if (G.auto && G.doorsOpen) setTimeout(() => { if (G.auto && G.doorsOpen) toggleDoors(); }, 900);
  }
}

// ---------- incidents ----------
function triggerIncident() {
  const inc = pickIncident();
  G.incident = inc; G.incidentUntil = G.elapsed + 40;
  showBanner(`${inc.title}：${inc.msg}`, 8);
  audio.alarm();
  if (inc.id === 'signal') {
    G.redSignalS = Math.ceil((G.s + 340) / 300) * 300;
    G.redUntil = G.elapsed + rand(14, 22);
  }
  if (inc.id === 'door') G.doorFault = true;
  if (inc.id === 'alarm') G.alarmLimit = true;
  if (inc.id === 'slip' && G.weather.rain === 0) G.weather = WEATHERS[2];
}

// ---------- environment (day/night + weather) ----------
const skyDay = new THREE.Color(0x9fd3e8), skyDusk = new THREE.Color(0xf2a56b),
      skyNight = new THREE.Color(0x101c30), skyGrey = new THREE.Color(0xaebfc6);
const tmpColor = new THREE.Color();
function updateEnvironment(dt, t) {
  G.timeOfDay = (G.timeOfDay + dt * 24 / 420) % 24; // full day ~7 min
  const h = G.timeOfDay;
  const sunAng = (h - 6) / 12 * Math.PI;             // sunrise 6h, sunset 18h
  const daylight = THREE.MathUtils.clamp(Math.sin(sunAng), -0.25, 1);
  const duskiness = Math.max(0, 1 - Math.abs(Math.sin(sunAng)) * 2.6) * (h > 5 && h < 20 ? 1 : 0);
  tmpColor.copy(skyNight).lerp(skyDay, THREE.MathUtils.clamp(daylight * 1.5, 0, 1));
  tmpColor.lerp(skyDusk, duskiness * 0.55);
  if (G.weather.id !== 'sun') tmpColor.lerp(skyGrey, G.weather.id === 'cloud' ? 0.45 : 0.65);
  if (daylight <= 0) tmpColor.lerp(skyNight, 0.75);
  scene.background.copy(tmpColor);
  scene.fog.color.copy(tmpColor);
  scene.fog.far = G.weather.fog * (daylight <= 0 ? 0.75 : 1);
  scene.fog.near = Math.min(120, scene.fog.far * 0.32);
  const overcast = G.weather.id === 'sun' ? 1 : G.weather.id === 'cloud' ? 0.62 : 0.42;
  sun.intensity = Math.max(0, daylight) * 2.3 * overcast;
  sun.color.setHex(0xfff2d8).lerp(new THREE.Color(0xff9a4d), duskiness);
  sun.position.set(Math.cos(sunAng) * 190, Math.max(14, Math.sin(sunAng) * 210), -130);
  hemi.intensity = 0.32 + Math.max(0, daylight) * 0.68;
  const night = THREE.MathUtils.clamp(0.25 - daylight, 0, 1);
  M.glass.emissiveIntensity = 0.06 + night * 0.85;
  lampGlowMat.opacity = night * 0.95;
  headlight.intensity = night * 900 + (G.weather.rain ? 260 : 0);
  headlight.position.set(PLAYER_X, 2.2, FRONT_Z);
  headlight.target.position.set(PLAYER_X, 0.4, FRONT_Z - 90);
  sunBall.position.set(Math.cos(sunAng) * 620, Math.sin(sunAng) * 430 + 20, -760);
  sunBall.visible = daylight > -0.12 && G.weather.id === 'sun';
  const moonAng = ((h + 12) % 24 - 6) / 12 * Math.PI;
  moonBall.position.set(Math.cos(moonAng) * 560, Math.max(60, Math.sin(moonAng) * 380), -720);
  moonBall.visible = daylight < 0.12;
  // clouds drift
  for (const c of clouds) {
    c.position.x += dt * 1.6;
    if (c.position.x > 260) c.position.x = -260;
    c.children.forEach(s => s.material = M.cloud);
  }
  M.cloud.color.setHex(G.weather.rain ? 0x8d9aa6 : 0xffffff);
  M.cloud.opacity = G.weather.id === 'sun' ? 0.85 : 0.96;
  // rain
  const raining = G.weather.rain > 0;
  rain.visible = raining;
  if (raining) {
    const count = G.quality === 'high' ? RAIN_MAX : G.quality === 'medium' ? 1400 : 600;
    rainGeo.setDrawRange(0, count);
    const pos = rainGeo.attributes.position.array;
    const fall = dt * (26 + G.weather.rain * 9);
    for (let i = 0; i < count; i++) {
      pos[i * 3 + 1] -= fall;
      pos[i * 3 + 2] += G.speed * dt * 0.92;
      if (pos[i * 3 + 1] < -1.5) pos[i * 3 + 1] = rand(30, 44);
      if (pos[i * 3 + 2] > 28) pos[i * 3 + 2] -= 118;
    }
    rainGeo.attributes.position.needsUpdate = true;
    if (G.weather.id === 'storm' && rng() < dt * 0.07) {
      hemi.intensity = 2.4; setTimeout(() => audio.thunder(), rand(300, 1200));
    }
  }
  return { daylight, night };
}

// ---------- physics + gameplay ----------
function currentLimit() {
  let lim = LIMIT;
  if (G.alarmLimit) lim = Math.min(lim, 40);
  if (G.weather.id === 'storm') lim = Math.min(lim, 60);
  if (G.weather.id === 'fog') lim = Math.min(lim, 50);
  return lim;
}
function signalAspect() {
  if (G.redSignalS !== null && G.s < G.redSignalS && G.elapsed < G.redUntil) return 'red';
  if (nextStationS() - G.s < 260) return 'amber';
  return 'green';
}
function updatePhysics(dt) {
  const power = keys['w'] || keys['arrowup'] || touchHold.power;
  const brake = keys['s'] || keys['arrowdown'] || touchHold.brake;
  const emergency = keys[' '];
  if (G.auto && !G.doorsOpen) {
    const dist = nextStationS() - G.s;
    const redAhead = G.redSignalS !== null && G.elapsed < G.redUntil && G.redSignalS > G.s;
    let target = autopilotTarget(dist, redAhead, redAhead ? G.redSignalS - G.s : 9999);
    target = Math.min(target, currentLimit());
    const err = target - G.speed * 3.6;
    G.notch = THREE.MathUtils.clamp(err * 0.55, -3.4, 4);
    if (dist < 3.2 && G.speed < 0.55 && G.scoredIdx < G.nextIdx) {
      G.speed = 0; G.notch = 0;
      setTimeout(() => { if (G.auto && !G.doorsOpen) toggleDoors(); }, 500);
    }
    if (redAhead && G.redSignalS - G.s < 14 && G.speed < 0.4) { G.speed = 0; G.notch = 0; }
  } else if (!G.auto) {
    if (emergency) G.notch = -4;
    else if (power) G.notch = Math.min(4, G.notch + dt * 5);
    else if (brake) G.notch = Math.max(-3, G.notch - dt * 5);
    else G.notch += (0 - G.notch) * Math.min(1, dt * 2.2);
  }
  if (G.doorsOpen) G.notch = Math.min(G.notch, 0);
  const slip = (G.incident?.id === 'slip' && G.elapsed < G.incidentUntil) || G.weather.rain > 0;
  const weakPower = G.incident?.id === 'power' && G.elapsed < G.incidentUntil;
  let accel = 0;
  if (G.notch > 0) accel = G.notch * 0.34 * (1 - G.speed / 34) * (weakPower ? 0.5 : 1);
  else if (G.notch < 0) accel = G.notch * (G.notch <= -3.9 ? 0.34 : 0.42) * (slip ? 0.62 : 1);
  accel -= G.speed * 0.0045 + (G.speed > 0.05 ? 0.035 : 0);
  const prevSpeed = G.speed;
  G.speed = Math.max(0, G.speed + accel * dt);
  if (prevSpeed > 3 && G.speed <= 3 && G.notch < -1) audio.brakeSqueal();
  G.s += G.speed * dt;
  // clickety-clack over rail joints
  if (G.speed > 4 && G.s - G.lastClickety > 25) { G.lastClickety = G.s; audio.clickety(); }
  // overspeed
  const lim = currentLimit();
  if (G.speed * 3.6 > lim + 6 && G.elapsed - G.overspeedWarned > 6) {
    G.overspeedWarned = G.elapsed;
    addScore(-60, `⚠️ 超速！限速 ${lim}`);
    audio.alarm();
  }
  // passed red signal?
  if (G.redSignalS !== null) {
    if (G.s > G.redSignalS + 2 && G.elapsed < G.redUntil) {
      addScore(-300, '🚨 衝紅燈！嚴重違規');
      audio.alarm(); G.redSignalS = null;
    } else if (G.elapsed >= G.redUntil) {
      G.redSignalS = null;
      showMsg('🟢 訊號恢復綠燈，可以開車');
      audio.announceChime();
    }
  }
  // missed station
  if (G.s > nextStationS() + 62 && G.scoredIdx < G.nextIdx) {
    addScore(-150, `😱 衝過${stationName(G.nextIdx)}站冇停！`);
    G.scoredIdx = G.nextIdx; G.nextIdx++;
  }
  // incidents schedule
  if (G.started && G.elapsed > G.nextIncidentAt) {
    triggerIncident();
    G.nextIncidentAt = G.elapsed + rand(55, 105);
  }
  if (G.incident && G.elapsed > G.incidentUntil) G.incident = null;
  // door animation
  const target = G.doorsOpen ? 1 : 0;
  G.doorAnim += (target - G.doorAnim) * Math.min(1, dt * 3.2);
  for (const car of playerTrain.userData.cars)
    for (const dg of car.userData.doors) {
      if (dg.userData.side !== -1) continue; // platform side only
      const o = G.doorAnim * 0.68;
      dg.userData.p1.position.z = -0.37 - o; dg.userData.win1.position.z = -0.37 - o;
      dg.userData.p2.position.z = 0.37 + o; dg.userData.win2.position.z = 0.37 + o;
    }
  for (const dg of interiorDoors) {
    const o = G.doorAnim * 0.68;
    dg.userData.p1.position.z = -0.37 - o; dg.userData.win1.position.z = -0.37 - o;
    dg.userData.p2.position.z = 0.37 + o; dg.userData.win2.position.z = 0.37 + o;
  }
  audio.update(G.speed * 3.6, G.notch, G.weather.rain > 0);
}

// ---------- world recycling ----------
function updateWorld(dt, t) {
  const s = G.s;
  // sleepers
  let idx = 0;
  const base = Math.floor(s / 1.35) * 1.35;
  for (let i = 0; i < SLEEPERS; i++) {
    const z = -((base + i * 1.35) - s) + 14;
    for (const tx of [PLAYER_X, ONCOMING_X]) {
      dummy.position.set(tx, -1.12, z); dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix(); sleeperMesh.setMatrixAt(idx++, dummy.matrix);
    }
  }
  sleeperMesh.instanceMatrix.needsUpdate = true;
  for (const g of buildings) {
    if (g.userData.s < s - 90) placeBuilding(g, g.userData.s + 76 * 24);
    g.position.z = -(g.userData.s - s);
  }
  for (const g of trees) {
    if (g.userData.s < s - 60) g.userData.s += 60 * 30;
    g.position.z = -(g.userData.s - s);
  }
  for (const g of lamps) {
    if (g.userData.s < s - 60) g.userData.s += 36 * 55;
    g.position.z = -(g.userData.s - s);
  }
  // stations: previous, next, next+1
  const idxs = [G.nextIdx - 1, G.nextIdx, G.nextIdx + 1];
  stationPool.forEach((g, i) => {
    assignStation(g, idxs[i]);
    g.position.z = -(stationPos(idxs[i]) - s) - 19 + 9.5;
    // station group origin aligns so stop board (z=-19 local) meets train front at stop
    g.position.z = -(stationPos(idxs[i]) - s);
  });
  for (const g of signals) {
    if (g.userData.s < s - 80) g.userData.s += 6 * 300;
    g.position.z = -(g.userData.s - s);
    const isRed = G.redSignalS !== null && Math.abs(g.userData.s - G.redSignalS) < 1 && G.elapsed < G.redUntil;
    const nearStation = Math.abs(g.userData.s - nextStationS()) < 320 && g.userData.s < nextStationS();
    setSignal(g, isRed ? 'red' : nearStation ? 'amber' : 'green');
  }
  // oncoming trains
  for (const tr of oncoming) {
    if (tr.userData.s < s - 320) {
      if (rng() < dt * 0.14) { tr.userData.s = s + rand(750, 1050); tr.userData.speed = rand(15, 22); }
    } else {
      tr.userData.s -= tr.userData.speed * dt;
      const z = -(tr.userData.s - s);
      tr.position.z = z + 70;
      if (Math.abs(z) < 60 && !tr.userData.horned) { tr.userData.horned = true; audio.horn(); }
      if (z > 160) tr.userData.horned = false;
    }
    if (tr.userData.s < s - 320) tr.position.z = -1600;
  }
  for (const car of roadCars) {
    car.userData.s += car.userData.speed * dt;
    if (car.userData.s < s - 160) car.userData.s = s + rand(500, 950);
    if (car.userData.s > s + 1100) car.userData.s = s - 120;
    car.position.set(car.userData.x, -1.55, -(car.userData.s - s));
  }
  // train bob / sway
  const sway = Math.sin(t * 2.1) * 0.004 * Math.min(1, G.speed / 12);
  playerTrain.rotation.z = sway;
  playerTrain.position.y = Math.sin(t * 7.3) * 0.012 * Math.min(1, G.speed / 15);
  cab.rotation.z = sway * 0.7;
  interior.rotation.z = sway;
  sun.target.position.set(0, 0, -40);
}

// ---------- camera ----------
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
function updateCamera(dt, t) {
  const shake = Math.min(1, G.speed / 20) * 0.02;
  const shX = Math.sin(t * 13.7) * shake, shY = Math.cos(t * 17.3) * shake * 0.7;
  if (G.cam === 'cab') {
    camPos.set(PLAYER_X + shX, 2.78 + shY, FRONT_Z + 2.5);
    camLook.set(PLAYER_X + shX * 2, 2.35, FRONT_Z - 90);
  } else if (G.cam === 'chase') {
    camPos.set(PLAYER_X + 11.5, 7.5, 26);
    camLook.set(PLAYER_X, 1.8, -34);
  } else if (G.cam === 'trackside') {
    if (G.s > G.tracksideS - 12) G.tracksideS = G.s + rand(230, 330);
    const z = -(G.tracksideS - G.s);
    camPos.set(-13.5, 3.4, z);
    camLook.set(PLAYER_X, 1.9, Math.max(z - 130, -30));
  } else { // passenger cabin: rear corner of car 2, clear of seats/poles/walking paths
    camPos.set(PLAYER_X + 0.55 + shX, 2.35 + shY, -9.5 + 20.2 + 8.8);
    // occlusion guard: a passenger walking/standing into the lens must not black out the view
    for (const p of cabinPeople) {
      const d = Math.hypot(p.position.x - 0.55, p.position.z - 8.8);
      if (d < 1.05 && p.visible) { p.visible = false; p.userData.camHidden = true; }
      else if (d >= 1.25 && p.userData.camHidden) { p.visible = true; p.userData.camHidden = false; }
    }
    const cp = Math.cos(look.pitch);
    camLook.set(
      camPos.x + Math.sin(look.yaw) * cp * 30,
      camPos.y + Math.sin(look.pitch) * 30 - 2.2,
      camPos.z - Math.cos(look.yaw) * cp * 30);
  }
  if (G.cam === 'cab' && (look.yaw || look.pitch)) {
    const cp = Math.cos(look.pitch);
    camLook.set(camPos.x + Math.sin(look.yaw) * cp * 60,
      camPos.y + Math.sin(look.pitch) * 60 - 0.4,
      camPos.z - Math.cos(look.yaw) * cp * 60);
  }
  const k = G.cam === 'trackside' ? 1 : Math.min(1, dt * 7);
  if (snapCam) { camera.position.copy(camPos); snapCam = false; }
  else camera.position.lerp(camPos, k);
  camera.lookAt(camLook);
  camera.fov = G.cam === 'cab' ? 68 + Math.min(9, G.speed * 0.32) : G.cam === 'passenger' ? (camera.aspect < 1 ? 74 : 64) : 60;
  camera.updateProjectionMatrix();
}

// ---------- HUD ----------
function updateHUD(env) {
  const kmh = Math.round(G.speed * 3.6);
  $('speed').textContent = kmh;
  $('speed').style.color = kmh > currentLimit() + 3 ? '#ff6b60' : '#fff';
  $('limit').textContent = `限速 ${currentLimit()}`;
  const dist = Math.max(0, Math.round(nextStationS() - G.s));
  $('next-station').textContent = `下一站：${stationName(G.nextIdx)}`;
  $('dist').textContent = G.doorsOpen ? '車門開啟中' : `距離 ${dist} 米`;
  $('score').textContent = `分數 ${G.score}（最佳 ${G.best}）`;
  const hh = Math.floor(G.timeOfDay), mm = Math.floor((G.timeOfDay - hh) * 60);
  $('clock').textContent = `${G.weather.label} · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}${env.night > 0.5 ? ' 🌙' : ''}`;
  const aspect = signalAspect();
  $('signal-dot').className = aspect;
  $('signal-text').textContent = '訊號：' + { green: '綠燈', amber: '黃燈，準備入站', red: '紅燈，停低！' }[aspect];
  $('door-state').textContent = G.doorsOpen ? '🚪 車門開啟' : '🚪 車門關閉';
  $('auto-state').textContent = G.auto ? '🤖 自動駕駛' : '🧑‍✈️ 手動駕駛';
  $('cam-state').textContent = CAM_LABEL[G.cam];
  const fill = $('notch-fill');
  const pct = Math.abs(G.notch) / 4 * 50;
  fill.style.width = pct + '%';
  fill.style.left = G.notch >= 0 ? '50%' : (50 - pct) + '%';
  fill.style.background = G.notch > 0.15 ? '#2ecc71' : G.notch < -0.15 ? '#ff6b60' : '#8899aa';
  $('notch-val').textContent = G.notch > 0.15 ? `P${Math.ceil(G.notch)}` : G.notch < -0.15 ? (G.notch <= -3.9 ? '緊急' : `B${Math.ceil(-G.notch)}`) : 'N';
}

// ---------- main loop ----------
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize(); applyQuality();
cycleCamRestore();
function applyCamVisibility() {
  interior.visible = G.cam === 'passenger';
  playerTrain.visible = G.cam !== 'passenger';
  playerTrain.userData.cars[0].visible = G.cam !== 'cab';
  cab.visible = G.cam === 'cab';
}
function cycleCamRestore() { applyCamVisibility(); }
let last = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const t = now / 1000;
  if (G.started) {
    G.elapsed += dt;
    updatePhysics(dt);
    updatePassengers(dt, t);
  }
  const env = updateEnvironment(G.started ? dt : dt * 0.2, t);
  updateWorld(dt, t);
  updateCamera(dt, t);
  if (G.started) updateHUD(env);
  renderer.render(scene, camera);
}
requestAnimationFrame(loop);

$('start-btn').onclick = () => {
  audio.init();
  G.started = true;
  $('loading').style.display = 'none';
  $('hud').hidden = false;
  showBanner(`🚇 港島綫往柴灣，下一站${stationName(G.nextIdx)}。${G.auto ? '自動駕駛開咗。' : '撳 W 加速開車！'}`, 6);
  audio.announceChime();
  audio.speak(`歡迎乘搭港島綫，下一站${stationName(G.nextIdx)}`);
};
if (params.get('autostart') === '1') {
  const iv = setInterval(() => {
    if (!$('start-btn').disabled) { clearInterval(iv); $('start-btn').click(); }
  }, 200);
}
window.__game = G;
window.__toggleDoors = toggleDoors;
window.__cabinState = () => cabinPeople.map(p => p.userData.state);
if (params.get('flow') === '1') {
  const iv2 = setInterval(() => {
    if (G.started) { clearInterval(iv2); setTimeout(() => toggleDoors(), 600); }
  }, 200);
}

// 3D guide scene: "Rider in the dune valley". A 10 s deterministic Three.js animation: the same frame number always draws the same picture.
// The page plays it for free in a canvas and captures a few frames as guide pictures. Nothing here talks to a paid service.
import * as THREE from '/vendor/three/three.module.js';
import { rigCamera } from './rig.js';

// the frames the stills are made from (one per camera shot) and what each shot is
export const SHOTS = [
  { id: 's1', frame: 10, label: 'Low side tracking', extra: 'Low side tracking shot of the galloping horse, the whole horse and rider visible.' },
  { id: 's2', frame: 70, label: 'Close side view', extra: 'Closer side view of the horse and rider, dust behind the hooves.' },
  { id: 's3', frame: 130, label: 'From behind', extra: 'Seen from behind and slightly above the rider, the valley ahead.' },
  { id: 's4', frame: 235, label: 'High wide reveal', extra: 'High wide shot of the winding valley, the rider small but clearly visible, the sun low on the horizon.' },
];
export const FIRST_STILL = 's1', LAST_STILL = 's4';

export function createDunesScene(canvas, W = 1280, H = 720) {
  
  
  const FPS = 24, DUR = 10;
  
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false); // false: leave the canvas size to the page CSS
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  
  const scene = new THREE.Scene();
  const SKY_LOW = new THREE.Color(0xf6c58a), SKY_HIGH = new THREE.Color(0x5f8fc4);
  scene.fog = new THREE.FogExp2(0xe9b98a, 0.0075);
  
  // sky dome with a low sun glow
  const sunDir = new THREE.Vector3(-0.55, 0.28, 0.78).normalize();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(900, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { lo: { value: SKY_LOW }, hi: { value: SKY_HIGH }, sun: { value: sunDir }, gc: { value: new THREE.Vector3(1, .72, .42) } },
      vertexShader: 'varying vec3 v; void main(){ v = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying vec3 v; uniform vec3 lo,hi,sun,gc; void main(){ float h = clamp(v.y*1.6,0.,1.); vec3 c = mix(lo,hi,pow(h,.7)); float s = max(dot(normalize(v),sun),0.); c += gc*pow(s,24.)*.55 + vec3(1.,.9,.7)*pow(s,400.)*2.; gl_FragColor = vec4(c,1.); }'
    })
  );
  scene.add(sky);
  
  // ---------- terrain: a winding valley between big dunes ----------
  const pathX = z => 14 * Math.sin(z * 0.022) + 6 * Math.sin(z * 0.057 + 1.3);
  function hash(x, z) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); }
  function vnoise(x, z) {
    const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
    const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
    return (hash(xi, zi) * (1 - u) + hash(xi + 1, zi) * u) * (1 - v) + (hash(xi, zi + 1) * (1 - u) + hash(xi + 1, zi + 1) * u) * v;
  }
  function height(x, z) {
    const d = x - pathX(z);
    const wall = Math.min(Math.abs(d) / 26, 1.6);
    let h = (wall * wall) * 14;                                   // valley walls
    const wx = x + 8 * Math.sin(z * 0.05), wz = z + 6 * Math.sin(x * 0.04);
    h += 5 * Math.abs(Math.sin(wx * 0.045 + wz * 0.02)) * Math.min(wall, 1.2); // crested dunes
    h += 3 * vnoise(x * 0.05, z * 0.05);
    h += 0.07 * Math.sin(d * 3.2 + vnoise(x * 0.4, z * 0.4) * 4) * (1 - Math.min(wall, 1) * 0.3); // wind ripples
    h += 0.05 * vnoise(x * 1.7, z * 1.7);
    return h;
  }
  {
    const SEG = 480, X0 = -150, X1 = 150, Z0 = -40, Z1 = 230;
    const g = new THREE.PlaneGeometry(X1 - X0, Z1 - Z0, SEG, SEG);
    g.rotateX(-Math.PI / 2);
    g.translate((X0 + X1) / 2, 0, (Z0 + Z1) / 2);
    const p = g.attributes.position, col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), y = height(x, z);
      p.setY(i, y);
      const t = THREE.MathUtils.clamp(y / 16, 0, 1), n = vnoise(x * 0.9, z * 0.9);
      col[i * 3] = 0.78 + 0.16 * t + 0.03 * n; col[i * 3 + 1] = 0.55 + 0.12 * t + 0.03 * n; col[i * 3 + 2] = 0.33 + 0.08 * t;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }));
    m.receiveShadow = true; scene.add(m);
  }
  
  // lights
  // ---------- scenery: rocks and dry shrubs along the valley (cheap instanced meshes, fixed positions) ----------
  {
    const rockG = new THREE.DodecahedronGeometry(1, 0), rockM = new THREE.MeshStandardMaterial({ color: 0xa07c58, roughness: 1, flatShading: true });
    const shrubG = new THREE.ConeGeometry(0.6, 0.55, 6), shrubM = new THREE.MeshStandardMaterial({ color: 0x9c8a52, roughness: 1, flatShading: true });
    const rocks = new THREE.InstancedMesh(rockG, rockM, 140), shrubs = new THREE.InstancedMesh(shrubG, shrubM, 260);
    const dm = new THREE.Object3D(); let nr = 0, ns = 0;
    for (let i = 0; i < 900 && (nr < 140 || ns < 260); i++) {
      const z = -20 + hash(i, 3.1) * 245, side = hash(i, 7.7) < 0.5 ? -1 : 1, off = 6 + hash(i, 1.9) * 38;
      const x = pathX(z) + side * off, y = height(x, z);
      if (hash(i, 9.3) < 0.35 && nr < 140) {
        const k = 0.25 + hash(i, 5.5) * 1.1; dm.position.set(x, y - k * 0.1, z); dm.rotation.set(hash(i, 2) * 6, hash(i, 4) * 6, hash(i, 6) * 6); dm.scale.set(k * (1 + hash(i, 8) * 0.8), k * 0.7, k * (1 + hash(i, 10) * 0.6)); dm.updateMatrix(); rocks.setMatrixAt(nr++, dm.matrix);
      } else if (ns < 260) {
        const k = 0.35 + hash(i, 5.1) * 0.5; dm.position.set(x, y + k * 0.1, z); dm.rotation.set(0, hash(i, 4.4) * 6, 0); dm.scale.set(k * 1.5, k * 0.8, k * 1.5); dm.updateMatrix(); shrubs.setMatrixAt(ns++, dm.matrix);
      }
    }
    rocks.count = nr; shrubs.count = ns; rocks.castShadow = shrubs.castShadow = true; rocks.receiveShadow = true; scene.add(rocks, shrubs);
  }

  const sunL = new THREE.DirectionalLight(0xffd29a, 3.2);
  sunL.castShadow = true;
  sunL.shadow.mapSize.set(2048, 2048);
  const sc = sunL.shadow.camera; sc.left = -14; sc.right = 14; sc.top = 14; sc.bottom = -14; sc.near = 1; sc.far = 80;
  sunL.shadow.bias = -0.0004; sunL.shadow.normalBias = 0.04;
  scene.add(sunL, sunL.target);
  const hemi = new THREE.HemisphereLight(0xa9c4e8, 0xb07a4a, 0.85);
  scene.add(hemi);
  
  // ---------- horse + rider (stylised, built from primitives) ----------
  const M = (c, r = 0.8) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
  const coat = M(0x4a2916, 0.7), dark = M(0x1b120c, 0.8), cloth = M(0x2a2a33, 0.9), scarfM = M(0xd6531f, 0.9), skin = M(0xb98660, 0.8), saddleM = M(0x6b3a1c, 0.6);
  function mesh(geo, mat) { const m = new THREE.Mesh(geo, mat); m.castShadow = true; return m; }
  function caps(r, len, mat) { return mesh(new THREE.CapsuleGeometry(r, len, 6, 12), mat); }
  
  const horse = new THREE.Group();   // origin: ground-level under the body, facing +Z
  const body = new THREE.Group(); horse.add(body);
  const torso = caps(0.43, 1.25, coat); torso.rotation.x = Math.PI / 2; torso.position.set(0, 1.45, 0); body.add(torso);
  const chest = mesh(new THREE.SphereGeometry(0.47, 16, 12), coat); chest.position.set(0, 1.45, 0.78); body.add(chest);
  const rump = mesh(new THREE.SphereGeometry(0.46, 16, 12), coat); rump.position.set(0, 1.5, -0.78); body.add(rump);
  const neck = new THREE.Group(); neck.position.set(0, 1.75, 0.95); body.add(neck);
  const neckM = caps(0.2, 0.75, coat); neckM.position.set(0, 0.42, 0.22); neckM.rotation.x = 0.62; neck.add(neckM);
  const head = new THREE.Group(); head.position.set(0, 0.88, 0.55); neck.add(head);
  const skull = caps(0.16, 0.45, coat); skull.rotation.x = 1.15; skull.position.set(0, -0.12, 0.22); head.add(skull);
  const muzzle = mesh(new THREE.SphereGeometry(0.13, 12, 10), dark); muzzle.position.set(0, -0.3, 0.45); head.add(muzzle);
  for (const s of [-1, 1]) { const ear = mesh(new THREE.ConeGeometry(0.05, 0.16, 8), coat); ear.position.set(0.08 * s, 0.12, 0.05); head.add(ear); }
  // mane: a few flapping tufts
  const maneP = [];
  for (let i = 0; i < 6; i++) { const t = mesh(new THREE.ConeGeometry(0.07, 0.4, 6), dark); t.position.set(0, 0.5 + i * 0.1, 0.05 + i * 0.07); t.rotation.x = -1.2; neck.add(t); maneP.push(t); }
  // tail: chain
  const tailP = []; let tp = new THREE.Group(); tp.position.set(0, 1.75, -1.15); body.add(tp);
  for (let i = 0; i < 4; i++) { const seg = caps(0.07 - i * 0.01, 0.3, dark); seg.position.set(0, -0.2, 0); const j = new THREE.Group(); j.add(seg); const nx = new THREE.Group(); nx.position.set(0, -0.4, 0); j.add(nx); tp.add(j); tailP.push(j); tp = nx; }
  // legs: hip pivot -> upper -> knee pivot -> lower -> hoof
  const legs = [];
  function leg(x, z, front) {
    const hip = new THREE.Group(); hip.position.set(x, 1.28, z); body.add(hip);
    const up = caps(front ? 0.12 : 0.15, 0.5, coat); up.position.y = -0.3; hip.add(up);
    const knee = new THREE.Group(); knee.position.y = -0.62; hip.add(knee);
    const lo = caps(0.075, 0.5, coat); lo.position.y = -0.32; knee.add(lo);
    const hoof = mesh(new THREE.CylinderGeometry(0.085, 0.1, 0.12, 10), dark); hoof.position.y = -0.7; knee.add(hoof);
    legs.push({ hip, knee, front });
  }
  leg(-0.2, 0.7, true); leg(0.2, 0.7, true); leg(-0.2, -0.75, false); leg(0.2, -0.75, false);
  // saddle + rider
  const saddle = mesh(new THREE.BoxGeometry(0.55, 0.12, 0.6), saddleM); saddle.position.set(0, 1.93, -0.05); body.add(saddle);
  const rider = new THREE.Group(); rider.position.set(0, 1.98, -0.05); body.add(rider);
  const rTorso = caps(0.22, 0.45, cloth); rTorso.position.set(0, 0.45, 0.05); rTorso.rotation.x = 0.35; rider.add(rTorso);
  const rHead = mesh(new THREE.SphereGeometry(0.15, 14, 12), skin); rHead.position.set(0, 0.98, 0.2); rider.add(rHead);
  const turban = mesh(new THREE.SphereGeometry(0.17, 14, 10), scarfM); turban.scale.set(1, 0.7, 1); turban.position.set(0, 1.07, 0.19); rider.add(turban);
  for (const s of [-1, 1]) {
    const th = caps(0.11, 0.35, cloth); th.position.set(0.22 * s, 0.05, 0.12); th.rotation.set(0.9, 0, -0.25 * s); rider.add(th);
    const arm = caps(0.07, 0.4, cloth); arm.position.set(0.18 * s, 0.55, 0.38); arm.rotation.x = 1.1; rider.add(arm);
  }
  // scarf tail streaming behind the rider
  const scarf = []; let sp = new THREE.Group(); sp.position.set(0, 0.95, 0.0); rider.add(sp);
  for (let i = 0; i < 5; i++) { const seg = mesh(new THREE.BoxGeometry(0.16, 0.02, 0.3), scarfM); seg.position.set(0, 0, -0.15); const j = new THREE.Group(); j.add(seg); const nx = new THREE.Group(); nx.position.set(0, 0, -0.3); j.add(nx); sp.add(j); scarf.push(j); sp = nx; }
  // cloak
  const cloak = mesh(new THREE.ConeGeometry(0.34, 0.9, 12, 1, true), cloth); cloak.material = cloth.clone(); cloak.material.side = THREE.DoubleSide; cloak.position.set(0, 0.35, -0.3); cloak.rotation.x = -1.35; rider.add(cloak);
  scene.add(horse);
  
  // ---------- dust ----------
  const dustTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,225,185,.85)'); g.addColorStop(1, 'rgba(255,225,185,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const DUST_N = 260, dust = [];
  for (let i = 0; i < DUST_N; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustTex, transparent: true, depthWrite: false, fog: true })); s.userData = { i, off: hash(i, 1), side: hash(i, 2) - 0.5, dz: hash(i, 3), up: hash(i, 4) }; scene.add(s); dust.push(s); }
  
  // ---------- motion ----------
  const SPEED = 11;                                  // m/s along the valley
  const posAt = t => { const z = 4 + SPEED * t; return new THREE.Vector3(pathX(z), 0, z); };
  
  function placeHorse(t) {
    const p = posAt(t), ahead = posAt(t + 0.15), back = posAt(t - 0.15);
    const gy = height(p.x, p.z);
    const stride = t * 2.6 * Math.PI * 2;            // gait phase (about 2.6 strides a second)
    const bob = Math.abs(Math.sin(stride)) * 0.1;
    horse.position.set(p.x, gy + bob, p.z);
    const yaw = Math.atan2(ahead.x - back.x, ahead.z - back.z);
    const pitch = -Math.atan2(height(ahead.x, ahead.z) - height(back.x, back.z), 3.3);
    horse.rotation.set(0, yaw, 0);
    body.rotation.set(pitch + 0.05 * Math.sin(stride * 2 + 1), 0, 0.04 * Math.sin(stride));
    legs.forEach((l, i) => {
      const ph = stride + [0, 0.5, 2.0, 2.5][i];    // rough gallop order
      const sw = Math.sin(ph), lift = Math.max(0, Math.cos(ph));
      l.hip.rotation.x = (l.front ? 0.75 : 0.65) * sw - (l.front ? 0.05 : 0.15);
      l.knee.rotation.x = (l.front ? -1 : 1) * 0.0 + (l.front ? 1.1 : -0.9) * lift * (l.front ? -1 : 1) * -1;
    });
    neck.rotation.x = -0.15 + 0.1 * Math.sin(stride + 0.6); head.rotation.x = 0.1 * Math.sin(stride + 1.2);
    maneP.forEach((m, i) => { m.rotation.z = 0.35 * Math.sin(stride * 1.5 - i * 0.6); });
    tailP.forEach((j, i) => { j.rotation.x = 0.55 + 0.25 * Math.sin(stride * 1.2 - i * 0.7); j.rotation.z = 0.2 * Math.sin(stride - i); });
    scarf.forEach((j, i) => { j.rotation.x = -0.1 + 0.14 * Math.sin(stride * 1.4 - i * 0.8); j.rotation.y = 0.2 * Math.sin(stride * 0.9 - i); });
    rider.rotation.x = 0.1 * Math.sin(stride + 0.4) - 0.05;
    cloak.rotation.z = 0.12 * Math.sin(stride * 1.3);
    sunL.position.copy(horse.position).addScaledVector(sunDir, 50); sunL.target.position.copy(horse.position);
  }
  
  function placeDust(t) {
    const h = posAt(t);
    dust.forEach(s => {
      const { off, side, dz, up } = s.userData;
      const life = 1.6, ts = (t - off * 10 + 10) % 10;          // spawn time wrapped into the clip
      const age = ((t - (off * 12)) % life + life) % life;       // continuous loop of puffs
      const spawnT = t - age; if (spawnT < 0) { s.visible = false; return; }
      const sp = posAt(spawnT);
      const x = sp.x + side * 1.2 + age * side * 0.9, z = sp.z - 0.4 - dz * 0.8;
      s.visible = true;
      s.position.set(x, height(x, z) + 0.15 + age * (0.5 + up * 0.8), z);
      const k = age / life;
      s.scale.setScalar(0.5 + k * (1.8 + up * 1.4));
      s.material.opacity = 0.5 * (1 - k) * Math.min(1, age * 6);
    });
  }
  
  // ---------- camera: three shots over 10 s ----------
  const cam = new THREE.PerspectiveCamera(32, W / H, 0.3, 1200);
  const smooth = x => x * x * (3 - 2 * x);
  const lerp3 = (a, b, k) => a.clone().lerp(b, k);
  let camStyle = 'auto';
  function placeCamera(t) {
    const p = posAt(t), g = new THREE.Vector3(p.x, height(p.x, p.z), p.z);
    const yaw = horse.rotation.y, fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), side = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    if (camStyle !== 'auto') { // one of the shared camera styles (rig.js) around the horse
      const c = rigCamera(camStyle, t, { x: g.x, y: g.y + 1.5, z: g.z }, { x: fwd.x, z: fwd.z }, 2.6);
      if (c) { const gy = height(c.px, c.pz) + 0.6; cam.position.set(c.px, Math.max(c.py, gy), c.pz); cam.fov = c.fov; cam.lookAt(c.lx, c.ly, c.lz); cam.updateProjectionMatrix(); return; }
    }
    const at = (f, s, y) => g.clone().addScaledVector(fwd, f).addScaledVector(side, s).add(new THREE.Vector3(0, y, 0));
    let pos, look;
    if (t < 4) {                       // low side tracking, slightly ahead, dolly in
      const k = smooth(t / 4);
      pos = lerp3(at(8, -11, 0.9), at(5, -8, 1.1), k); look = at(0.4, 0, 1.7); cam.fov = 30;
      const gy = height(pos.x, pos.z) + 0.5; if (pos.y < gy) pos.y = gy;
    } else if (t < 7) {                // swing round behind, rise
      const k = smooth((t - 4) / 3);
      const a = k * Math.PI * 0.62;    // arc from the left side to behind
      pos = g.clone().addScaledVector(side, -8 * Math.cos(a)).addScaledVector(fwd, 5 - 12 * Math.sin(a)).add(new THREE.Vector3(0, 1.1 + 1.6 * k, 0));
      look = at(1.5 + 2 * k, 0, 1.8); cam.fov = 30 - 4 * k;
    } else {                           // pull up and back for the wide reveal of the valley
      const k = smooth((t - 7) / 3);
      pos = lerp3(at(-6.2, 2.96, 2.7), at(-17, 6, 8.5), k); look = lerp3(at(4, 0, 1.8), at(18, 0, 2.6), k); cam.fov = 26 + 6 * k;
    }
    cam.position.copy(pos); cam.lookAt(look); cam.updateProjectionMatrix();
  }
  
  // the look of the valley follows the story: same land, horse and camera, different sky, light and air
  const MOODS = {
    dusk: { low: 0xf6c58a, high: 0x5f8fc4, fog: 0xe9b98a, dens: 0.0075, sun: 0xffd29a, si: 3.2, hs: 0xa9c4e8, hg: 0xb07a4a, hi: 0.85, ex: 1.05, glow: [1, .72, .42] },
    storm: { low: 0x6b5a78, high: 0x2a2f45, fog: 0x6f6478, dens: 0.011, sun: 0xb9a7c9, si: 1.1, hs: 0x7d86a8, hg: 0x4a4252, hi: 0.55, ex: 0.95, glow: [.55, .48, .66] },
    night: { low: 0x2a3560, high: 0x080b24, fog: 0x1c2447, dens: 0.008, sun: 0xa9c2ff, si: 1.9, hs: 0x5566a8, hg: 0x2a2f4d, hi: 0.9, ex: 1.25, glow: [.35, .45, .8] },
    sunrise: { low: 0xffb7a0, high: 0x86a9d8, fog: 0xf2b8a2, dens: 0.0075, sun: 0xffc8a0, si: 3.0, hs: 0xb9c9ee, hg: 0xc08a6a, hi: 0.85, ex: 1.05, glow: [1, .6, .5] },
    noon: { low: 0xcfe3f3, high: 0x3f7fd0, fog: 0xe8dcc4, dens: 0.004, sun: 0xfff1d6, si: 3.8, hs: 0xbdd4f2, hg: 0xc99a62, hi: 0.95, ex: 1.1, glow: [.9, .9, .8] },
    rain: { low: 0xaab2b8, high: 0x707b86, fog: 0x9aa2a6, dens: 0.01, sun: 0xdfe6ea, si: 1.4, hs: 0xa7b4c2, hg: 0x85796a, hi: 0.8, ex: 1.0, glow: [.6, .65, .7] },
    sandstorm: { low: 0xd9a066, high: 0xa8764a, fog: 0xc9915a, dens: 0.03, sun: 0xf2b878, si: 1.8, hs: 0xd8b080, hg: 0xa87a48, hi: 0.7, ex: 1.0, glow: [.9, .6, .3] },
  };
  function setMood(name) {
    const k = MOODS[name] || MOODS.dusk;
    SKY_LOW.set(k.low); SKY_HIGH.set(k.high); scene.fog.color.set(k.fog); scene.fog.density = k.dens;
    sunL.color.set(k.sun); sunL.intensity = k.si; hemi.color.set(k.hs); hemi.groundColor.set(k.hg); hemi.intensity = k.hi;
    renderer.toneMappingExposure = k.ex; sky.material.uniforms.gc.value.set(...k.glow);
  }
  const renderFrame = i => { const t = Math.max(0, Math.min(FPS * DUR - 1, i)) / FPS; placeHorse(t); placeDust(t); placeCamera(t); renderer.render(scene, cam); };
  renderFrame(0);
  return { FPS, FRAMES: FPS * DUR, renderFrame, setMood, setCamera(id) { camStyle = id || 'auto'; }, moods: Object.keys(MOODS), resize(w, h) { renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }, dispose() { renderer.dispose(); } };
  
}

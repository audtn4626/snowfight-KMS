import * as THREE from 'three';

// ============ 기본 설정 ============
const MAP_RADIUS = 55;
const EYE = 1.6;
const $ = (id) => document.getElementById(id);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

$('nickname').value = '눈사람' + Math.floor(100 + Math.random() * 900);

// ============ 3D 장면 ============
const renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x10294f, 60, 160);
const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 400);
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

// 하늘 + 오로라
{
  const skyGeo = new THREE.SphereGeometry(300, 16, 12);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP;
      void main(){ float h = normalize(vP).y;
        vec3 c = mix(vec3(0.10,0.20,0.42), vec3(0.02,0.05,0.18), smoothstep(0.0,0.6,h));
        c += vec3(0.0,0.35,0.25) * pow(max(0.0, sin(normalize(vP).x*3.0 + h*6.0)), 3.0) * smoothstep(0.15,0.55,h) * (1.0-smoothstep(0.55,0.9,h));
        c += vec3(0.25,0.05,0.35) * pow(max(0.0, sin(normalize(vP).z*2.0 - h*4.0)), 3.0) * smoothstep(0.25,0.6,h) * (1.0-smoothstep(0.6,0.95,h));
        gl_FragColor = vec4(c,1.0); }`,
  });
  scene.add(new THREE.Mesh(skyGeo, skyMat));
  // 별
  const starPos = [];
  for (let i = 0; i < 700; i++) {
    const a = Math.random() * Math.PI * 2, e = Math.random() * Math.PI * 0.45 + 0.08;
    starPos.push(Math.cos(a) * Math.cos(e) * 280, Math.sin(e) * 280, Math.sin(a) * Math.cos(e) * 280);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
  scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false })));
}
scene.add(new THREE.HemisphereLight(0xbcd8ff, 0x44608a, 1.05));
const moon = new THREE.DirectionalLight(0xffffff, 1.1);
moon.position.set(40, 70, 20);
scene.add(moon);

// 땅
{
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(MAP_RADIUS + 30, 48),
    new THREE.MeshLambertMaterial({ color: 0xeaf4ff }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);
  // 경계 울타리 표시
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(MAP_RADIUS - 0.3, MAP_RADIUS, 64),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02;
  scene.add(ring);
}

// 엄폐물 (상자/울타리) — 충돌 AABB 목록
const colliders = [];
function addBox(x, z, w, h, d, color) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d),
    new THREE.MeshLambertMaterial({ color }));
  mesh.position.set(x, h / 2, z);
  scene.add(mesh);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.15, 0.18, d + 0.15),
    new THREE.MeshLambertMaterial({ color: 0xffffff }));
  cap.position.set(x, h + 0.09, z);
  scene.add(cap);
  colliders.push({ x, z, hw: w / 2 + 0.35, hd: d / 2 + 0.35 });
}
{
  const spots = [
    [0, -14], [14, 0], [-14, 0], [0, 14], [20, 20], [-20, 20], [20, -20], [-20, -20],
    [32, 6], [-32, -6], [6, 32], [-6, -32], [38, -26], [-38, 26], [26, 38], [-26, -38],
    [10, -30], [-10, 30], [30, 12], [-30, -12],
  ];
  spots.forEach(([x, z], i) => {
    if (i % 3 === 0) addBox(x, z, 3.4, 1.1, 0.5, 0x8a5a33);       // 울타리
    else if (i % 3 === 1) addBox(x, z, 1.6, 1.6, 1.6, 0xa9743f); // 상자
    else addBox(x, z, 2.2, 2.2, 2.2, 0xdbeafe);                  // 눈 블록
  });
}

// 소나무 / 눈사람 / 크리스마스트리
function pineTree(x, z, s) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 1.2, 6),
    new THREE.MeshLambertMaterial({ color: 0x6b4423 }));
  trunk.position.y = 0.6; g.add(trunk);
  const green = new THREE.MeshLambertMaterial({ color: 0x1d5c3a });
  [[1.7, 2.4, 2.0], [1.3, 2.0, 3.4], [0.9, 1.7, 4.7]].forEach(([r, h, y]) => {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 8), green);
    cone.position.y = y; g.add(cone);
    const snow = new THREE.Mesh(new THREE.ConeGeometry(r * 0.72, h * 0.55, 8),
      new THREE.MeshLambertMaterial({ color: 0xffffff }));
    snow.position.y = y + h * 0.28; g.add(snow);
  });
  g.position.set(x, 0, z); g.scale.setScalar(s);
  scene.add(g);
  colliders.push({ x, z, hw: 0.55, hd: 0.55 });
}
for (let i = 0; i < 34; i++) {
  const a = (i / 34) * Math.PI * 2 + Math.random() * 0.15;
  const r = MAP_RADIUS - 3 - Math.random() * 7;
  pineTree(Math.cos(a) * r, Math.sin(a) * r, 0.9 + Math.random() * 0.7);
}
[[24, -8], [-24, 8], [8, 24], [-8, -24], [42, 18], [-42, -18]].forEach(([x, z]) => pineTree(x, z, 1.15));

function snowmanDeco(x, z) {
  const g = new THREE.Group();
  const white = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const b1 = new THREE.Mesh(new THREE.SphereGeometry(0.85, 14, 12), white); b1.position.y = 0.8;
  const b2 = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 12), white); b2.position.y = 1.95;
  g.add(b1, b2);
  const black = new THREE.MeshBasicMaterial({ color: 0x111111 });
  [-0.18, 0.18].forEach(dx => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), black);
    eye.position.set(dx, 2.1, 0.5); g.add(eye);
  });
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.5, 8),
    new THREE.MeshLambertMaterial({ color: 0xf97316 }));
  nose.rotation.x = Math.PI / 2; nose.position.set(0, 1.95, 0.7); g.add(nose);
  g.position.set(x, 0, z);
  scene.add(g);
  colliders.push({ x, z, hw: 0.9, hd: 0.9 });
}
snowmanDeco(6, -6); snowmanDeco(-18, -18); snowmanDeco(18, 18);

// 가운데 크리스마스트리
{
  const g = new THREE.Group();
  const green = new THREE.MeshLambertMaterial({ color: 0x166534 });
  [[3.2, 4.5, 3], [2.4, 3.8, 5.6], [1.6, 3.2, 8]].forEach(([r, h, y]) => {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 10), green);
    cone.position.y = y; g.add(cone);
  });
  const colors = [0xef4444, 0xfacc15, 0x38bdf8, 0xf472b6, 0xffffff];
  for (let i = 0; i < 60; i++) {
    const y = 1.6 + Math.random() * 7.6;
    const r = 3.4 - (y - 1.6) * 0.28;
    const a = Math.random() * Math.PI * 2;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8),
      new THREE.MeshBasicMaterial({ color: colors[i % colors.length] }));
    bulb.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
    g.add(bulb);
  }
  const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.55),
    new THREE.MeshBasicMaterial({ color: 0xfde047 }));
  star.position.y = 10.1; g.add(star);
  scene.add(g);
  colliders.push({ x: 0, z: 0, hw: 2.4, hd: 2.4 });
}

// 내리는 눈
let snowPoints;
{
  const N = 900, pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 140;
    pos[i * 3 + 1] = Math.random() * 40;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 140;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  snowPoints = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 0.16 }));
  scene.add(snowPoints);
}

// ============ 캐릭터 만들기 (눈·코·볼터치로 앞뒤 구분) ============
const BODY_COLORS = [0x38bdf8, 0xf472b6, 0x4ade80, 0xfacc15, 0xa78bfa, 0xfb923c, 0x2dd4bf, 0xf87171];
function nameSprite(name) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.font = 'bold 34px sans-serif'; ctx.textAlign = 'center';
  ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.lineWidth = 6;
  ctx.strokeText(name, 128, 42); ctx.fillStyle = '#fff'; ctx.fillText(name, 128, 42);
  const tex = new THREE.CanvasTexture(c);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sp.scale.set(2.0, 0.5, 1); sp.position.y = 2.32;
  return sp;
}
// 머리 위 HP 바 (캔버스 스프라이트, HP 바뀔 때만 다시 그림)
function makeHpBar() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 20;
  const tex = new THREE.CanvasTexture(c);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sp.scale.set(1.15, 0.18, 1); sp.position.y = 2.02;
  sp.userData = { canvas: c, tex, lastHp: -1 };
  drawHpBar(sp, 100, 100);
  return sp;
}
function drawHpBar(sp, hp, maxHp) {
  if (!sp || sp.userData.lastHp === hp) return;
  sp.userData.lastHp = hp;
  const ctx = sp.userData.canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 20);
  ctx.fillStyle = 'rgba(0,0,0,.65)';
  ctx.fillRect(0, 0, 128, 20);
  const ratio = Math.max(0, Math.min(1, hp / (maxHp || 100)));
  ctx.fillStyle = ratio > 0.4 ? '#4ade80' : '#ef4444';
  ctx.fillRect(2, 2, 124 * ratio, 16);
  ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 126, 18);
  sp.userData.tex.needsUpdate = true;
}
// 인간 눈사람 캐릭터: 작은 머리(헤드샷 이점), 다리/팔/목도리, 팀 모자 색
function makeCharacter(name, colorIdx, isSanta, team) {
  const g = new THREE.Group();
  const teamColor = team === 'red' ? 0xdc2626 : team === 'blue' ? 0x2563eb : null;
  const bodyColor = isSanta ? 0xdc2626 : (teamColor ?? BODY_COLORS[colorIdx % BODY_COLORS.length]);
  const snowMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const clothMat = new THREE.MeshLambertMaterial({ color: bodyColor });
  // 다리 + 부츠 (엉덩이 피벗: 걷기 모션에서 앞뒤로 흔듦)
  function makeLeg(side) {
    const pivot = new THREE.Group();
    pivot.position.set(0.16 * side, 0.58, 0);
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.3, 4, 8), clothMat);
    leg.position.y = -0.26; pivot.add(leg);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.34),
      new THREE.MeshLambertMaterial({ color: 0x334155 }));
    boot.position.set(0, -0.52, 0.05); pivot.add(boot);
    g.add(pivot);
    return pivot;
  }
  g.userData.legR = makeLeg(1);
  g.userData.legL = makeLeg(-1);
  // 몸통: 눈덩이 배 + 옷 조끼
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.46, 16, 14), snowMat);
  torso.position.y = 0.92; torso.scale.set(1, 1.18, 0.92); g.add(torso);
  const vest = new THREE.Mesh(new THREE.SphereGeometry(0.47, 16, 12, 0, Math.PI * 2, 0.5, 1.5), clothMat);
  vest.position.y = 0.94; vest.scale.set(1, 1.18, 0.94); g.add(vest);
  // 단추 (앞 구분)
  const black = new THREE.MeshBasicMaterial({ color: 0x111111 });
  [1.12, 0.92, 0.72].forEach(y => {
    const btn = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), black);
    btn.position.set(0, y, 0.43); g.add(btn);
  });
  // 목도리
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.09, 8, 18), clothMat);
  scarf.rotation.x = Math.PI / 2; scarf.position.y = 1.38; g.add(scarf);
  const scarfTail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.42, 0.05), clothMat);
  scarfTail.position.set(0.18, 1.12, 0.38); scarfTail.rotation.z = 0.15; g.add(scarfTail);
  // 머리 (작게: 반경 0.26)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 18, 14),
    new THREE.MeshLambertMaterial({ color: 0xfff7ed }));
  head.position.y = 1.58; g.add(head);
  // 눈
  [-0.09, 0.09].forEach(dx => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), black);
    eye.position.set(dx, 1.64, 0.235); g.add(eye);
    const shine = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff }));
    shine.position.set(dx + 0.013, 1.655, 0.265); g.add(shine);
  });
  // 당근 코
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.24, 8),
    new THREE.MeshLambertMaterial({ color: 0xf97316 }));
  nose.rotation.x = Math.PI / 2; nose.position.set(0, 1.57, 0.32); g.add(nose);
  // 볼터치
  [-0.16, 0.16].forEach(dx => {
    const cheek = new THREE.Mesh(new THREE.CircleGeometry(0.055, 12),
      new THREE.MeshBasicMaterial({ color: 0xf9a8d4, transparent: true, opacity: 0.85 }));
    cheek.position.set(dx, 1.52, 0.215);
    cheek.rotation.y = dx > 0 ? 0.55 : -0.55;
    g.add(cheek);
  });
  // 입
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.014, 6, 12, Math.PI),
    new THREE.MeshBasicMaterial({ color: 0x9a3412 }));
  mouth.position.set(0, 1.47, 0.24); mouth.rotation.z = Math.PI; g.add(mouth);
  // 모자 (팀 색깔)
  const hat = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.52, 14), clothMat);
  hat.position.y = 1.95; hat.rotation.z = 0.14; g.add(hat);
  const pom = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), snowMat);
  pom.position.set(0.08, 2.2, 0); g.add(pom);
  const brim = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.06, 8, 18), snowMat);
  brim.rotation.x = Math.PI / 2; brim.position.y = 1.78; g.add(brim);
  if (isSanta) {
    const beard = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.45, 10), snowMat);
    beard.position.set(0, 1.3, 0.14); beard.rotation.x = 0.25; g.add(beard);
  }
  // 팔 (어깨 피벗 그룹: 던지는 모션 회전용) + 벙어리장갑
  function makeArm(side) {
    const pivot = new THREE.Group();
    pivot.position.set(0.44 * side, 1.22, 0);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.36, 4, 8), clothMat);
    arm.position.y = -0.26; pivot.add(arm);
    const mitten = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), snowMat);
    mitten.position.y = -0.52; pivot.add(mitten);
    pivot.rotation.z = 0.3 * side;
    g.add(pivot);
    return pivot;
  }
  g.userData.armR = makeArm(1);
  g.userData.armL = makeArm(-1);
  // 레인보우 무적 반짝임 (평소 숨김, 버프 중에만 무지개색으로 빛남)
  const aura = new THREE.Mesh(new THREE.SphereGeometry(0.88, 18, 14),
    new THREE.MeshBasicMaterial({
      color: 0xf472b6, transparent: true, opacity: 0.32,
      depthWrite: false, side: THREE.DoubleSide,
    }));
  aura.position.y = 1.0;
  aura.visible = false;
  g.add(aura);
  g.userData.rainbowAura = aura;
  g.userData.walkPhase = Math.random() * Math.PI * 2;
  g.userData.walkAmp = 0;
  g.userData.hpBar = makeHpBar();
  g.add(g.userData.hpBar);
  if (name) { const ns = nameSprite(name); g.userData.nameSprite = ns; g.add(ns); }
  g.rotation.order = 'YXZ';
  return g;
}

// 걷기 모션: 이동 속도에 맞춰 팔·다리를 앞뒤로 흔든다.
// speed(m/s)가 0이면 진폭이 서서히 줄어 자연스럽게 멈춘다.
// 달리기/스피드 버프처럼 빠를수록 흔들림 주기도 빨라진다. (속도 자체가 입력이라 자동 반영)
// throwAnim>0이면 오른팔은 던지는 모션이 우선한다.
function updateWalkAnim(group, speed, dt, throwAnim) {
  const u = group.userData;
  if (!u.legL) return;
  const targetAmp = speed > 0.4 ? Math.min(0.85, 0.35 + speed * 0.07) : 0;
  // 진폭을 부드럽게 따라가게 (멈출 때 뚝 끊기지 않음)
  u.walkAmp += (targetAmp - u.walkAmp) * Math.min(1, dt * 10);
  if (u.walkAmp < 0.01 && speed <= 0.4) {
    u.legL.rotation.x = 0; u.legR.rotation.x = 0;
    u.armL.rotation.x = 0;
    if (!(throwAnim > 0)) u.armR.rotation.x = 0;
    return;
  }
  u.walkPhase += dt * (2.2 + speed * 1.55); // 빠를수록 발걸음 주기 단축
  const swing = Math.sin(u.walkPhase) * u.walkAmp;
  u.legL.rotation.x = swing;
  u.legR.rotation.x = -swing;
  u.armL.rotation.x = -swing * 0.85; // 왼팔은 왼다리와 반대
  if (!(throwAnim > 0)) u.armR.rotation.x = swing * 0.85;
}
function stopWalkAnim(group) {
  const u = group.userData;
  if (!u.legL) return;
  u.walkAmp = 0;
  u.legL.rotation.x = 0; u.legR.rotation.x = 0;
  u.armL.rotation.x = 0; u.armR.rotation.x = 0;
}

// 1인칭 팔 + 눈덩이 (카메라에 붙임)
const viewArm = new THREE.Group();
{
  const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.34, 4, 8),
    new THREE.MeshLambertMaterial({ color: 0x38bdf8 }));
  sleeve.rotation.x = 1.1; sleeve.position.set(0, -0.05, 0.12);
  const hand = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8),
    new THREE.MeshLambertMaterial({ color: 0xffe3c2 }));
  hand.position.set(0, 0.02, -0.12);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10),
    new THREE.MeshLambertMaterial({ color: 0xffffff }));
  ball.position.set(0, 0.1, -0.14);
  viewArm.add(sleeve, hand, ball);
  viewArm.position.set(0.42, -0.42, -0.65);
  viewArm.userData.ball = ball;
  camera.add(viewArm);
  scene.add(camera);
}
let throwAnim = 0; // 던지는 모션 진행도

// ============ 게임 상태 ============
const state = {
  mode: 'menu', // menu | solo | multi
  phase: 'lobby', // lobby | playing | break | finished
  round: 0, rounds: 3, phaseEndsAt: 0, serverOffset: 0,
  myId: 0, isHost: false, code: '',
  hp: 100, alive: true, score: 0, kills: 0, deaths: 0,
  frozenUntil: 0, respawnAt: 0, freezeAmmo: 1,
  gameMode: 'survival', team: null, teamScore: { red: 0, blue: 0 },
  buffs: { speed: 0, machine: 0, rainbow: 0, jump: 0 }, // performance.now 기준 만료 시각
  spectateId: 0,
  sensitivity: 1.0,
};
const me = { x: 0, y: 0, z: 30, vy: 0, yaw: 0, pitch: 0, crouch: false, grounded: true };
const remotes = new Map(); // id -> {group, name, buffer:[{t,x,y,z,yaw,flags,alive,frozen}], hp}
const projectiles = [];    // {mesh, vx,vy,vz, kind, owner, born, local}
const keys = {};
let joyVec = { x: 0, y: 0 };
let touchCrouch = false;

function banner(text, ms = 2200) {
  const b = $('banner'); b.textContent = text; b.classList.remove('hidden');
  clearTimeout(banner._t); banner._t = setTimeout(() => b.classList.add('hidden'), ms);
}
// 아이템/버프 정보 (서버 ITEM_DEFS와 같은 규칙)
const ITEM_INFO = {
  freeze:  { label: '❄ 빙결탄', spawn: '❄ 빙결탄 아이템 등장!', pickup: '❄ 빙결탄 획득!' },
  heal:    { label: '🍪 HP +20', spawn: '🍪 쿠키맨 등장! (HP +20)', pickup: '🍪 HP +20 회복!' },
  speed:   { label: '⚡ 스피드', spawn: '⚡ 스피드 쿠키맨 등장! (속도 2배)', pickup: '⚡ 스피드! 5초간 속도 2배!', buffSec: 5 },
  machine: { label: '💨 머신건', spawn: '💨 머신건 쿠키맨 등장! (연사)', pickup: '💨 머신건! 3초간 빠르게 던져요!', buffSec: 3 },
  rainbow: { label: '🌈 레인보우 무적', spawn: '🌈 레인보우 쿠키맨 등장! (무적)', pickup: '🌈 레인보우! 3초간 무적!', buffSec: 3 },
  jump:    { label: '⬆ 점프 x3', spawn: '⬆ 점프 쿠키맨 등장! (점프 3배)', pickup: '⬆ 점프! 5초간 점프 높이 3배!', buffSec: 5 },
};
const BUFF_KINDS = ['speed', 'machine', 'rainbow', 'jump'];
function hasBuff(kind, now) {
  return state.buffs[kind] > (now || performance.now());
}
function clearMyBuffs() {
  for (const k of BUFF_KINDS) state.buffs[k] = 0;
  updateBuffHud(performance.now());
}
// 서버가 보낸 남은 시간(ms) 맵으로 내 버프 만료 시각 동기화
function syncMyBuffs(remainMap) {
  const now = performance.now();
  for (const k of BUFF_KINDS) {
    state.buffs[k] = remainMap && remainMap[k] > 0 ? now + remainMap[k] : 0;
  }
  updateBuffHud(now);
}
let buffHudCache = '';
function updateBuffHud(now) {
  const chips = [];
  for (const k of BUFF_KINDS) {
    const remain = state.buffs[k] - now;
    if (remain > 0) {
      chips.push('<span class="buffChip buff-' + k + '">' + ITEM_INFO[k].label +
        ' ' + (remain / 1000).toFixed(1) + '초</span>');
    }
  }
  const html = chips.join('');
  if (html !== buffHudCache) { buffHudCache = html; $('buffInfo').innerHTML = html; }
}
function updateHud() {
  $('hpBar').style.width = Math.max(0, state.hp) + '%';
  $('hpBar').style.background = state.hp > 40
    ? 'linear-gradient(90deg,#22c55e,#86efac)' : 'linear-gradient(90deg,#ef4444,#fca5a5)';
  $('hpText').textContent = 'HP ' + Math.max(0, Math.round(state.hp));
  $('scoreInfo').textContent = `점수 ${state.score} · 킬 ${state.kills} · 데스 ${state.deaths}`;
  $('roundInfo').textContent = state.mode === 'solo'
    ? `라운드 ${state.round}/5 · 남은 산타 ${solo.santas.filter(s => s.alive).length}`
    : `라운드 ${Math.max(1, state.round)}/${state.rounds}`;
  const ts = $('teamScore');
  if (state.mode === 'multi' && state.gameMode === 'team') {
    ts.classList.remove('hidden');
    ts.innerHTML = '<span class="red">RED ' + state.teamScore.red + '</span> : ' +
      '<span class="blue">' + state.teamScore.blue + ' BLUE</span>';
  } else {
    ts.classList.add('hidden');
  }
  $('freezeInfo').textContent = state.freezeAmmo > 0
    ? '❄ 빙결탄 1개 (우클릭)'
    : '빙결탄 없음 · 맵의 ❄ 아이템을 주우세요';
}
function showHitMarker(headshot) {
  const h = $('hitMarker');
  h.className = headshot ? 'head' : '';
  h.classList.remove('hidden');
  clearTimeout(h._t);
  h._t = setTimeout(() => h.classList.add('hidden'), 260);
}
function addKillFeed(text) {
  const feed = $('killFeed');
  const div = document.createElement('div');
  div.className = 'kf';
  div.textContent = text;
  feed.appendChild(div);
  while (feed.children.length > 5) feed.removeChild(feed.firstChild);
  setTimeout(() => { if (div.parentNode) div.parentNode.removeChild(div); }, 4500);
}
// 눈 튀는 이펙트 (피 대신 눈)
const splashFx = [];
function snowSplash(x, y, z, big) {
  const N = big ? 42 : 24;
  const pos = new Float32Array(N * 3);
  const vel = [];
  for (let i = 0; i < N; i++) {
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    const a = Math.random() * Math.PI * 2, sp = 1 + Math.random() * 2.6;
    vel.push([Math.cos(a) * sp, 1.2 + Math.random() * 2.4, Math.sin(a) * sp]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({
    color: 0xffffff, size: 0.13, transparent: true, opacity: 0.95 }));
  scene.add(pts);
  splashFx.push({ pts, vel, born: performance.now() });
}
function updateSplashFx(dt, now) {
  for (let i = splashFx.length - 1; i >= 0; i--) {
    const fx = splashFx[i];
    const age = (now - fx.born) / 1000;
    if (age > 0.65) { scene.remove(fx.pts); splashFx.splice(i, 1); continue; }
    const pos = fx.pts.geometry.attributes.position;
    for (let j = 0; j < fx.vel.length; j++) {
      fx.vel[j][1] -= 9 * dt;
      pos.setXYZ(j,
        pos.getX(j) + fx.vel[j][0] * dt,
        Math.max(0.03, pos.getY(j) + fx.vel[j][1] * dt),
        pos.getZ(j) + fx.vel[j][2] * dt);
    }
    pos.needsUpdate = true;
    fx.pts.material.opacity = 0.95 * (1 - age / 0.65);
  }
}
function flashHit() {
  const f = $('hitFlash'); f.style.transition = 'none'; f.style.opacity = 1;
  requestAnimationFrame(() => { f.style.transition = 'opacity .45s'; f.style.opacity = 0; });
}

// ============ 오디오: 효과음(WebAudio 합성) + 배경음악 3곡 반복 ============
// 효과음은 외부 파일 없이 합성한다. 배경음악은 기존 bgm.mp3(1곡) +
// 코드 내 합성 루프 2곡을 순서대로 돌아가며 재생한다.
const bgm = $('bgm');
bgm.loop = false; // 끝나면 다음 곡으로
let musicOn = true;
let sfxOn = true;
let audioCtx = null;
let sfxGain = null;
let musicGain = null;
let noiseBuffer = null;

function ensureAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    audioCtx = new AC();
    sfxGain = audioCtx.createGain(); sfxGain.gain.value = 0.9;
    sfxGain.connect(audioCtx.destination);
    musicGain = audioCtx.createGain(); musicGain.gain.value = 0.5;
    musicGain.connect(audioCtx.destination);
    // 흰소음 버퍼 (눈 던지기/맞기/빙결 합성용)
    noiseBuffer = audioCtx.createBuffer(1, audioCtx.sampleRate, audioCtx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  return audioCtx;
}
// 브라우저 자동재생 정책: 첫 사용자 입력 후 AudioContext resume
addEventListener('pointerdown', ensureAudio);
addEventListener('keydown', ensureAudio);
addEventListener('touchstart', ensureAudio, { passive: true });

// 거리 감쇠: 가까울수록 크게, 45m 밖은 거의 안 들림
function distVol(x, z) {
  if (x === undefined || x === null) return 1;
  const d = Math.hypot(x - camera.position.x, z - camera.position.z);
  return Math.max(0, Math.min(1, 1 - d / 45)) ** 1.4;
}
function tone({ freq, freqEnd, type = 'sine', dur = 0.2, vol = 0.3, delay = 0, dest }) {
  const ctx = ensureAudio();
  if (!ctx) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain); gain.connect(dest || sfxGain);
  osc.start(t0); osc.stop(t0 + dur + 0.05);
}
function noiseSfx({ dur = 0.2, vol = 0.3, delay = 0, filterType = 'bandpass',
                    freq = 900, freqEnd, q = 1 }) {
  const ctx = ensureAudio();
  if (!ctx || !noiseBuffer) return;
  const t0 = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = filterType; filter.Q.value = q;
  filter.frequency.setValueAtTime(freq, t0);
  if (freqEnd) filter.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), t0 + dur);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter); filter.connect(gain); gain.connect(sfxGain);
  src.start(t0); src.stop(t0 + dur + 0.05);
}

// ---- 효과음 종류 ----
function sfxThrow(x, z) { // 눈 던지기 휙
  if (!sfxOn) return;
  const v = distVol(x, z);
  if (v <= 0.02) return;
  noiseSfx({ dur: 0.18, vol: 0.22 * v, freq: 1400, freqEnd: 350, q: 1.6 });
}
function sfxFreezeThrow(x, z) {
  if (!sfxOn) return;
  const v = distVol(x, z);
  if (v <= 0.02) return;
  noiseSfx({ dur: 0.25, vol: 0.2 * v, freq: 2400, freqEnd: 700, q: 2.5 });
  tone({ freq: 1800, freqEnd: 900, type: 'sine', dur: 0.22, vol: 0.1 * v });
}
function sfxHitConfirm(headshot) { // 내가 맞힘
  if (!sfxOn) return;
  noiseSfx({ dur: 0.09, vol: 0.28, filterType: 'lowpass', freq: 900, freqEnd: 300 });
  tone({ freq: headshot ? 950 : 650, freqEnd: headshot ? 620 : 430,
         type: 'triangle', dur: 0.12, vol: 0.26 });
  if (headshot) sfxHeadshot();
}
function sfxHeadshot() { // 헤드샷 딩!
  if (!sfxOn) return;
  tone({ freq: 1568, type: 'sine', dur: 0.35, vol: 0.3 });
  tone({ freq: 2093, type: 'sine', dur: 0.4, vol: 0.22, delay: 0.05 });
  tone({ freq: 2637, type: 'sine', dur: 0.45, vol: 0.14, delay: 0.1 });
}
function sfxHurt() { // 내가 맞음 퍽
  if (!sfxOn) return;
  noiseSfx({ dur: 0.16, vol: 0.4, filterType: 'lowpass', freq: 700, freqEnd: 180 });
  tone({ freq: 170, freqEnd: 75, type: 'sine', dur: 0.2, vol: 0.38 });
}
function sfxDeath(mine, x, z) { // 죽음: 내려가는 소리
  if (!sfxOn) return;
  const v = mine ? 1 : distVol(x, z);
  if (v <= 0.02) return;
  [520, 415, 330, 247].forEach((f, i) =>
    tone({ freq: f, type: 'triangle', dur: 0.22, vol: 0.26 * v, delay: i * 0.13 }));
  noiseSfx({ dur: 0.35, vol: 0.18 * v, filterType: 'lowpass', freq: 500, freqEnd: 120 });
}
function sfxKill() { // 내가 처치: 올라가는 소리
  if (!sfxOn) return;
  [659, 880, 1175].forEach((f, i) =>
    tone({ freq: f, type: 'triangle', dur: 0.18, vol: 0.24, delay: i * 0.08 }));
}
function sfxFreezeBoom(x, z) { // 빙결탄 폭발: 얼음 깨지는 소리
  if (!sfxOn) return;
  const v = distVol(x, z);
  if (v <= 0.02) return;
  noiseSfx({ dur: 0.4, vol: 0.32 * v, filterType: 'highpass', freq: 2800, freqEnd: 5200 });
  [2093, 1568, 1175].forEach((f, i) =>
    tone({ freq: f, type: 'sine', dur: 0.3, vol: 0.14 * v, delay: i * 0.06 }));
}
function sfxFrozen() { // 내가 얼어붙음
  if (!sfxOn) return;
  tone({ freq: 1200, freqEnd: 300, type: 'sine', dur: 0.55, vol: 0.28 });
  noiseSfx({ dur: 0.5, vol: 0.16, filterType: 'highpass', freq: 3400 });
}
function sfxCountdown(final) {
  if (!sfxOn) return;
  tone({ freq: final ? 1047 : 659, type: 'square', dur: final ? 0.45 : 0.16, vol: 0.14 });
}
function sfxRoundStart() {
  if (!sfxOn) return;
  [523, 659, 784, 1047].forEach((f, i) =>
    tone({ freq: f, type: 'triangle', dur: 0.28, vol: 0.26, delay: i * 0.11 }));
}
function sfxRoundEnd() {
  if (!sfxOn) return;
  [784, 659, 523].forEach((f, i) =>
    tone({ freq: f, type: 'triangle', dur: 0.3, vol: 0.24, delay: i * 0.14 }));
}
function sfxFinished() { // 최종 종료 팡파레
  if (!sfxOn) return;
  [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) =>
    tone({ freq: f, type: 'triangle', dur: 0.34, vol: 0.26, delay: i * 0.15 }));
}
// 아이템별 획득 효과음 (종류마다 확실히 다르게)
function sfxPickup(kind) {
  if (!sfxOn) return;
  switch (kind) {
    case 'freeze': // 수정처럼 맑은 고음 아르페지오
      [1568, 2093, 2637, 3136].forEach((f, i) =>
        tone({ freq: f, type: 'sine', dur: 0.3, vol: 0.2, delay: i * 0.06 }));
      break;
    case 'heal': // 따뜻한 장3화음
      [523, 659, 784].forEach((f) =>
        tone({ freq: f, type: 'sine', dur: 0.55, vol: 0.2 }));
      tone({ freq: 1047, type: 'sine', dur: 0.5, vol: 0.14, delay: 0.12 });
      break;
    case 'speed': // 빠르게 치솟는 스윕 + 바람 소리
      tone({ freq: 380, freqEnd: 1520, type: 'sawtooth', dur: 0.32, vol: 0.14 });
      noiseSfx({ dur: 0.32, vol: 0.2, freq: 600, freqEnd: 2600, q: 1.4 });
      break;
    case 'machine': // 따다다다 연사 클릭
      for (let i = 0; i < 6; i++) {
        tone({ freq: 920, freqEnd: 540, type: 'square', dur: 0.05, vol: 0.16, delay: i * 0.07 });
      }
      break;
    case 'rainbow': // 마법 같은 무지개 아르페지오
      [523, 587, 659, 784, 880, 1047, 1175, 1319].forEach((f, i) =>
        tone({ freq: f, type: 'sine', dur: 0.5, vol: 0.18, delay: i * 0.07 }));
      tone({ freq: 2093, type: 'sine', dur: 0.8, vol: 0.1, delay: 0.5 });
      break;
    case 'jump': // 통통 튀는 보잉
      tone({ freq: 210, freqEnd: 940, type: 'sine', dur: 0.34, vol: 0.3 });
      tone({ freq: 940, freqEnd: 470, type: 'sine', dur: 0.22, vol: 0.16, delay: 0.32 });
      break;
    default:
      tone({ freq: 784, type: 'sine', dur: 0.25, vol: 0.2 });
  }
}

// ---- 배경음악 3곡 반복: bgm.mp3 -> 합성곡 2 -> 합성곡 3 -> bgm.mp3 ... ----
let musicTrack = 0; // 0: bgm.mp3, 1: 눈송이 왈츠(합성), 2: 오로라 밤(합성)
let synthTimer = null;
let synthState = null;

// 합성곡 정의: 코드 진행(주파수), 박자, 템포, 음색
const SYNTH_TRACKS = {
  1: { // 눈송이 왈츠: 3/4, 오르골 아르페지오
    bpm: 132, beatsPerBar: 3, bars: 16, wave: 'sine', pluckVol: 0.16,
    chords: [
      [261.6, 329.6, 392.0], [220.0, 261.6, 329.6],
      [174.6, 220.0, 261.6], [196.0, 246.9, 293.7],
    ],
    bass: [130.8, 110.0, 87.3, 98.0],
    melody: [0, 2, 1, 2, 0, 2, 1, 2, 2, 1, 0, 1],
  },
  2: { // 오로라 밤: 4/4, 느린 패드 + 성긴 멜로디
    bpm: 72, beatsPerBar: 4, bars: 8, wave: 'triangle', pluckVol: 0.13,
    chords: [
      [220.0, 261.6, 329.6], [174.6, 220.0, 261.6],
      [261.6, 329.6, 392.0], [196.0, 246.9, 293.7],
    ],
    bass: [110.0, 87.3, 130.8, 98.0],
    melody: [2, -1, 1, -1, 0, -1, 2, -1],
  },
};
function synthNote(freq, at, dur, vol, type) {
  const ctx = audioCtx;
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(vol, at + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(gain); gain.connect(musicGain);
  osc.start(at); osc.stop(at + dur + 0.05);
  if (synthState) synthState.nodes.push(osc);
}
function scheduleSynthBar(track, barIdx, barStart) {
  const beatSec = 60 / track.bpm;
  const chord = track.chords[barIdx % track.chords.length];
  const bass = track.bass[barIdx % track.bass.length];
  // 베이스 (마디 첫 박)
  synthNote(bass, barStart, beatSec * track.beatsPerBar * 0.95, 0.14, 'sine');
  if (track.beatsPerBar === 3) {
    // 왈츠: 1박 베이스, 2·3박 코드 아르페지오 + 오르골 멜로디
    for (let beat = 0; beat < 3; beat++) {
      chord.forEach((f, i) => {
        synthNote(f * 2, barStart + beat * beatSec + i * beatSec / 3,
          beatSec * 0.9, track.pluckVol * 0.7, track.wave);
      });
    }
    const mIdx = track.melody[barIdx % track.melody.length];
    if (mIdx >= 0) synthNote(chord[mIdx] * 4, barStart, beatSec * 1.6, track.pluckVol, 'sine');
  } else {
    // 패드 코드 (마디 내내) + 성긴 멜로디
    chord.forEach((f) => synthNote(f * 2, barStart, beatSec * 4, 0.045, 'triangle'));
    for (let beat = 0; beat < 4; beat++) {
      const mIdx = track.melody[(barIdx * 4 + beat) % track.melody.length];
      if (mIdx >= 0) {
        synthNote(chord[mIdx] * 4, barStart + beat * beatSec, beatSec * 1.8, track.pluckVol, 'sine');
      }
    }
  }
}
function startSynthTrack(idx) {
  stopSynthTrack();
  const ctx = ensureAudio();
  if (!ctx) return;
  const track = SYNTH_TRACKS[idx];
  const barSec = (60 / track.bpm) * track.beatsPerBar;
  synthState = {
    track, bar: 0, nextBarAt: ctx.currentTime + 0.1,
    endAt: ctx.currentTime + 0.1 + barSec * track.bars, nodes: [],
  };
  const tick = () => {
    if (!synthState || !musicOn) return;
    const nowT = ctx.currentTime;
    while (synthState.bar < track.bars && synthState.nextBarAt < nowT + 0.35) {
      scheduleSynthBar(track, synthState.bar, synthState.nextBarAt);
      synthState.bar += 1;
      synthState.nextBarAt += barSec;
    }
    if (nowT >= synthState.endAt) { nextMusicTrack(); return; }
    synthTimer = setTimeout(tick, 120);
  };
  tick();
}
function stopSynthTrack() {
  if (synthTimer) { clearTimeout(synthTimer); synthTimer = null; }
  if (synthState) {
    for (const n of synthState.nodes) { try { n.stop(); } catch { /* 이미 끝남 */ } }
    synthState = null;
  }
}
function playCurrentTrack() {
  if (!musicOn) return;
  ensureAudio();
  if (musicTrack === 0) {
    bgm.volume = 0.55;
    bgm.play().catch(() => {});
  } else if (!synthState) {
    startSynthTrack(musicTrack); // 이미 재생 중이면 라운드가 바뀌어도 이어서 재생
  }
}
function nextMusicTrack() {
  musicTrack = (musicTrack + 1) % 3;
  if (musicTrack === 0) bgm.currentTime = 0;
  playCurrentTrack();
}
bgm.addEventListener('ended', () => { if (musicOn && musicTrack === 0) nextMusicTrack(); });
function startMusic() {
  if (!musicOn) return;
  playCurrentTrack();
}
function stopMusic() {
  bgm.pause();
  stopSynthTrack();
}
$('musicBtn').onclick = () => {
  musicOn = !musicOn;
  $('musicBtn').textContent = musicOn ? '음악 켜짐' : '음악 꺼짐';
  if (musicOn) startMusic(); else stopMusic();
};
$('sfxBtn').onclick = () => {
  sfxOn = !sfxOn;
  $('sfxBtn').textContent = sfxOn ? '효과음 켜짐' : '효과음 꺼짐';
  if (sfxOn) sfxPickup('heal'); // 켜졌는지 바로 들려줌
};

// ============ 입력: 키보드/마우스 ============
addEventListener('keydown', (e) => {
  if (e.code === 'Tab') { e.preventDefault(); toggleScoreboard(); return; }
  if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
    adjustSensitivity(e.code === 'BracketRight' ? 0.1 : -0.1);
    return;
  }
  keys[e.code] = true;
  if (e.code === 'Space') e.preventDefault();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
function adjustSensitivity(delta) {
  state.sensitivity = Math.min(3, Math.max(0.2, state.sensitivity + delta));
  const t = $('sensToast');
  t.textContent = '감도 ' + state.sensitivity.toFixed(1);
  t.classList.remove('hidden');
  clearTimeout(t._t); t._t = setTimeout(() => t.classList.add('hidden'), 1200);
}
addEventListener('contextmenu', (e) => e.preventDefault());

const canvas = $('game');
let pointerLocked = false;
document.addEventListener('pointerlockchange', () => {
  pointerLocked = document.pointerLockElement === canvas;
  $('lockHint').classList.toggle('hidden',
    pointerLocked || isTouch || state.mode === 'menu' || state.phase !== 'playing' || !state.alive);
});
function lockPointer() {
  if (isTouch || pointerLocked) return;
  canvas.requestPointerLock && canvas.requestPointerLock();
}
canvas.addEventListener('click', () => {
  if (state.mode !== 'menu' && state.phase === 'playing' && state.alive) lockPointer();
});
document.addEventListener('mousemove', (e) => {
  if (!pointerLocked || state.mode === 'menu') return;
  const s = 0.0022 * state.sensitivity;
  me.yaw -= e.movementX * s;
  me.pitch = Math.max(-1.45, Math.min(1.45, me.pitch - e.movementY * s));
});
let mouseDownAt = 0;
canvas.addEventListener('mousedown', (e) => {
  if (state.mode === 'menu' || state.phase !== 'playing') return;
  if (!state.alive && state.gameMode === 'team') { cycleSpectate(); return; }
  if (!pointerLocked && !isTouch) { lockPointer(); return; }
  if (e.button === 0) { mouseDownAt = performance.now(); tryThrow('snow'); }
  if (e.button === 2) tryThrow('freeze');
});
canvas.addEventListener('mouseup', () => { mouseDownAt = 0; });

// 태블릿 터치: 조이스틱 + 버튼 + 화면 드래그 시점
function setupTouch() {
  if (!isTouch) return;
  const joy = $('joystick'), knob = $('joyKnob');
  let joyId = null;
  joy.addEventListener('touchstart', (e) => { joyId = e.changedTouches[0].identifier; e.preventDefault(); }, { passive: false });
  addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyId) {
        const r = joy.getBoundingClientRect();
        let dx = (t.clientX - (r.left + r.width / 2)) / (r.width / 2);
        let dy = (t.clientY - (r.top + r.height / 2)) / (r.height / 2);
        const len = Math.hypot(dx, dy);
        if (len > 1) { dx /= len; dy /= len; }
        joyVec = { x: dx, y: dy };
        knob.style.transform = `translate(calc(-50% + ${dx * 36}px), calc(-50% + ${dy * 36}px))`;
      } else if (lookTouch.id === t.identifier) {
        const s = 0.0045 * state.sensitivity;
        me.yaw -= (t.clientX - lookTouch.x) * s;
        me.pitch = Math.max(-1.45, Math.min(1.45, me.pitch - (t.clientY - lookTouch.y) * s));
        lookTouch.x = t.clientX; lookTouch.y = t.clientY;
      }
    }
  }, { passive: false });
  addEventListener('touchend', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyId) {
        joyId = null; joyVec = { x: 0, y: 0 };
        knob.style.transform = 'translate(-50%,-50%)';
      }
      if (t.identifier === lookTouch.id) lookTouch.id = null;
    }
  });
  const lookTouch = { id: null, x: 0, y: 0 };
  canvas.addEventListener('touchstart', (e) => {
    for (const t of e.changedTouches) {
      if (t.clientX > innerWidth * 0.35 && lookTouch.id === null) {
        lookTouch.id = t.identifier; lookTouch.x = t.clientX; lookTouch.y = t.clientY;
      }
    }
    e.preventDefault();
  }, { passive: false });
  const bind = (id, down, up) => {
    const el = $(id);
    el.addEventListener('touchstart', (e) => { e.preventDefault(); down(); }, { passive: false });
    if (up) el.addEventListener('touchend', (e) => { e.preventDefault(); up(); }, { passive: false });
  };
  bind('btnThrow', () => { mouseDownAt = performance.now(); tryThrow('snow'); }, () => mouseDownAt = 0);
  bind('btnFreeze', () => tryThrow('freeze'));
  bind('btnJump', () => { keys['Space'] = true; setTimeout(() => keys['Space'] = false, 120); });
  bind('btnCrouch', () => touchCrouch = !touchCrouch);
  bind('sensPlus', () => adjustSensitivity(0.1));
  bind('sensMinus', () => adjustSensitivity(-0.1));
}
setupTouch();
$('sensPlus').addEventListener('click', () => adjustSensitivity(0.1));
$('sensMinus').addEventListener('click', () => adjustSensitivity(-0.1));
$('spectateBtn').onclick = () => cycleSpectate();

// ============ 투척 ============
let lastThrowAt = 0;
function tryThrow(kind) {
  const now = performance.now();
  if (state.phase !== 'playing' || !state.alive) return;
  if (now < state.frozenUntil) return;
  if (kind === 'freeze') {
    if (state.freezeAmmo <= 0) { banner('빙결탄이 없어요! 맵의 ❄ 아이템을 주우세요', 1200); return; }
    state.freezeAmmo -= 1;
    updateHud();
  } else {
    const delay = hasBuff('machine', now) ? 100 : 300; // 머신건 버프 중 0.1초
    if (now - lastThrowAt < delay) return;
    lastThrowAt = now;
  }
  throwAnim = 1;
  if (kind === 'freeze') sfxFreezeThrow(); else sfxThrow();
  const dir = new THREE.Vector3(
    -Math.sin(me.yaw) * Math.cos(me.pitch),
    Math.sin(me.pitch),
    -Math.cos(me.yaw) * Math.cos(me.pitch));
  if (state.mode === 'multi') {
    wsSend({ t: 'throw', kind, dx: dir.x, dy: dir.y, dz: dir.z });
    spawnProjectile(me.x + dir.x * 0.5, me.y + 1.55, me.z + dir.z * 0.5,
      dir.x * (kind === 'freeze' ? 22 : 26), dir.y * (kind === 'freeze' ? 22 : 26) + 2.2,
      dir.z * (kind === 'freeze' ? 22 : 26), kind, state.myId, true);
  } else if (state.mode === 'solo') {
    spawnProjectile(me.x + dir.x * 0.5, me.y + 1.55, me.z + dir.z * 0.5,
      dir.x * 26, dir.y * 26 + 2.2, dir.z * 26, kind, -1, true);
  }
}
const snowballGeo = new THREE.SphereGeometry(0.14, 10, 8);
const snowballMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
const freezeMat = new THREE.MeshBasicMaterial({ color: 0x67e8f9 });
function spawnProjectile(x, y, z, vx, vy, vz, kind, owner, local) {
  const mesh = new THREE.Mesh(snowballGeo, kind === 'freeze' ? freezeMat : snowballMat);
  if (kind === 'freeze') mesh.scale.setScalar(1.7);
  mesh.position.set(x, y, z);
  scene.add(mesh);
  projectiles.push({ mesh, vx, vy, vz, kind, owner, local, born: performance.now() });
}
function freezeBoomFx(x, y, z) {
  const ring = new THREE.Mesh(new THREE.SphereGeometry(0.4, 14, 10),
    new THREE.MeshBasicMaterial({ color: 0xa5f3fc, transparent: true, opacity: 0.7 }));
  ring.position.set(x, y, z);
  scene.add(ring);
  const start = performance.now();
  (function anim() {
    const t = (performance.now() - start) / 380;
    if (t >= 1) { scene.remove(ring); return; }
    ring.scale.setScalar(1 + t * 7);
    ring.material.opacity = 0.7 * (1 - t);
    requestAnimationFrame(anim);
  })();
}

// ============ 맵 아이템 (빙결탄 / 쿠키맨 회복) ============
const itemMeshes = new Map(); // id -> {group, kind, x, z}
function itemLabel(text, color) {
  const c = document.createElement('canvas'); c.width = 192; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.font = 'bold 36px sans-serif'; ctx.textAlign = 'center';
  ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.lineWidth = 6;
  ctx.strokeText(text, 96, 44); ctx.fillStyle = color; ctx.fillText(text, 96, 44);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(c), depthTest: false }));
  sp.scale.set(1.7, 0.57, 1); sp.position.y = 1.75;
  return sp;
}
function makeItemMesh(item) {
  const g = new THREE.Group();
  if (item.kind === 'freeze') {
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.42),
      new THREE.MeshBasicMaterial({ color: 0x67e8f9 }));
    crystal.position.y = 0.95; g.add(crystal);
    g.userData.spin = crystal;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.95, 28),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide, transparent: true, opacity: 0.8 }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04; g.add(ring);
    g.add(itemLabel('❄ 빙결탄', '#a5f3fc'));
  } else {
    // 쿠키맨 계열: 종류마다 몸 색·장식·바닥 링·라벨로 구분
    const style = {
      heal:    { body: 0xb07a45, ring: 0x4ade80, label: '🍪 HP +20', labelColor: '#bbf7d0' },
      speed:   { body: 0xfacc15, ring: 0xfacc15, label: '⚡ 스피드', labelColor: '#fef08a' },
      machine: { body: 0xfb923c, ring: 0xfb923c, label: '💨 머신건', labelColor: '#fed7aa' },
      rainbow: { body: 0xf472b6, ring: 0xf472b6, label: '🌈 레인보우 무적', labelColor: '#fbcfe8' },
      jump:    { body: 0x4ade80, ring: 0x4ade80, label: '⬆ 점프 x3', labelColor: '#bbf7d0' },
    }[item.kind] || { body: 0xb07a45, ring: 0x4ade80, label: '🍪 쿠키맨', labelColor: '#fff' };
    const cookie = new THREE.MeshLambertMaterial({ color: style.body });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.35, 4, 12), cookie);
    body.position.y = 0.72; g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 12), cookie);
    head.position.y = 1.32; g.add(head);
    const chip = new THREE.MeshBasicMaterial({ color: 0x3f2412 });
    [[-0.12, 1.4, 0.26], [0.13, 1.42, 0.25], [0, 0.85, 0.34], [-0.16, 0.62, 0.3], [0.17, 0.66, 0.3]]
      .forEach(([x, y, z]) => {
        const c = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), chip);
        c.position.set(x, y, z); g.add(c);
      });
    [-0.1, 0.1].forEach(dx => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xffffff }));
      eye.position.set(dx, 1.42, 0.27); g.add(eye);
    });
    // 종류별 장식
    if (item.kind === 'speed') {
      // 번개 모양 뿔
      const bolt = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.55, 4),
        new THREE.MeshBasicMaterial({ color: 0xffffff }));
      bolt.position.set(0, 1.82, 0); bolt.rotation.z = 0.35; g.add(bolt);
    } else if (item.kind === 'machine') {
      // 양손에 눈덩이 여러 개
      [-0.48, 0.48].forEach(dx => {
        for (let i = 0; i < 3; i++) {
          const ball = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8),
            new THREE.MeshLambertMaterial({ color: 0xffffff }));
          ball.position.set(dx, 0.62 + i * 0.24, 0.18); g.add(ball);
        }
      });
    } else if (item.kind === 'rainbow') {
      // 무지개 아치
      [0xef4444, 0xfacc15, 0x4ade80, 0x38bdf8].forEach((color, i) => {
        const arc = new THREE.Mesh(
          new THREE.TorusGeometry(0.62 - i * 0.09, 0.045, 8, 24, Math.PI),
          new THREE.MeshBasicMaterial({ color }));
        arc.position.y = 1.05; g.add(arc);
      });
    } else if (item.kind === 'jump') {
      // 발밑 스프링
      for (let i = 0; i < 3; i++) {
        const coil = new THREE.Mesh(new THREE.TorusGeometry(0.3 - i * 0.04, 0.045, 8, 20),
          new THREE.MeshBasicMaterial({ color: 0x166534 }));
        coil.rotation.x = Math.PI / 2; coil.position.y = 0.1 + i * 0.13; g.add(coil);
      }
    }
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.95, 28),
      new THREE.MeshBasicMaterial({ color: style.ring, side: THREE.DoubleSide, transparent: true, opacity: 0.8 }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04; g.add(ring);
    g.add(itemLabel(style.label, style.labelColor));
  }
  g.position.set(item.x, 0, item.z);
  scene.add(g);
  itemMeshes.set(item.id, { group: g, kind: item.kind, x: item.x, z: item.z });
}
function removeItemMesh(id) {
  const it = itemMeshes.get(id);
  if (it) { scene.remove(it.group); itemMeshes.delete(id); }
}
function clearItemMeshes() {
  for (const id of [...itemMeshes.keys()]) removeItemMesh(id);
}
function updateItemMeshes(now) {
  for (const it of itemMeshes.values()) {
    it.group.position.y = Math.sin(now / 380 + it.x) * 0.12;
    if (it.group.userData.spin) it.group.userData.spin.rotation.y = now / 500;
    else it.group.rotation.y = Math.sin(now / 700 + it.z) * 0.5;
  }
}

// ============ 멀티플레이 (웹소켓) ============
let ws = null;
let rosterList = [];
function wsConnect() {
  return new Promise((resolve, reject) => {
    if (ws && ws.readyState === 1) return resolve();
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(proto + '//' + location.host);
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error('서버 연결 실패'));
    ws.onmessage = (ev) => handleServer(JSON.parse(ev.data));
    ws.onclose = () => {
      if (state.mode === 'multi') {
        banner('서버 연결이 끊겼어요', 3000);
        exitToMenu();
      }
    };
  });
}
function wsSend(obj) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
}
// 연결 지연 측정 (ping/pong)
let pingTimer = null;
function startPing() {
  stopPing();
  const sendPing = () => wsSend({ t: 'ping', c: performance.now() });
  sendPing();
  pingTimer = setInterval(sendPing, 2000);
}
function stopPing() { if (pingTimer) clearInterval(pingTimer); pingTimer = null; }

function ensureRemote(id, name, team) {
  let r = remotes.get(id);
  if (!r) {
    const group = makeCharacter(name || '눈사람', id, false, team || null);
    group.visible = false;
    scene.add(group);
    r = { group, name: name || '눈사람', team: team || null, buffer: [], hp: 100,
          throwAnim: 0, alive: true, cur: null, fall: 0, buffMask: 0, buffUntil: {} };
    remotes.set(id, r);
  } else if ((name && r.name !== name) || (team !== undefined && team !== r.team)) {
    const wasVisible = r.group.visible;
    scene.remove(r.group);
    r.group = makeCharacter(name || r.name, id, false, team !== undefined ? team : r.team);
    r.group.visible = wasVisible;
    if (name) r.name = name;
    if (team !== undefined) r.team = team;
    scene.add(r.group);
  }
  return r;
}
function clearRemotes() {
  for (const r of remotes.values()) scene.remove(r.group);
  remotes.clear();
}

function handleServer(m) {
  const now = performance.now();
  switch (m.t) {
    case 'pong': {
      const rtt = Math.round(now - m.c);
      state.serverOffset = m.s + rtt / 2 - Date.now();
      $('latency').textContent = '연결 지연 ' + rtt + 'ms';
      break;
    }
    case 'error':
      $('menuError').textContent = m.msg;
      break;
    case 'joined': {
      state.mode = 'multi';
      state.myId = m.id; state.isHost = m.host; state.code = m.code;
      state.phase = m.phase; state.round = m.round; state.rounds = m.rounds;
      state.phaseEndsAt = m.endsAt;
      state.gameMode = m.mode || 'survival';
      state.team = m.team || null;
      state.teamScore = m.teamScore || { red: 0, blue: 0 };
      state.spectateId = 0;
      me.x = m.x; me.z = m.z; me.y = 0; me.yaw = m.yaw || 0; me.pitch = 0;
      state.hp = 100; state.alive = true; state.score = 0; state.kills = 0; state.deaths = 0;
      state.freezeAmmo = 1;
      clearMyBuffs();
      $('teamSelectError').textContent = '';
      $('menu').classList.add('hidden');
      $('final').classList.add('hidden');
      showLobby();
      startPing();
      updateHud();
      break;
    }
    case 'teamChosen':
      state.team = m.team;
      $('teamSelectError').textContent = '';
      refreshLobby();
      break;
    case 'teamError':
      $('teamSelectError').textContent = m.msg;
      banner(m.msg, 2200);
      refreshLobby();
      break;
    case 'buff': {
      // 다른 플레이어 버프 시작 알림 (레인보우 반짝임 등 즉시 표시)
      const r = remotes.get(m.id);
      if (r) {
        r.buffUntil[m.kind] = now + m.remainMs;
        const bit = { speed: 1, machine: 2, rainbow: 4, jump: 8 }[m.kind] || 0;
        r.buffMask |= bit;
      }
      break;
    }
    case 'hostChanged':
      state.isHost = true;
      banner('방장이 되었어요. 게임 시작을 눌러 주세요.');
      refreshLobby();
      break;
    case 'roster': {
      rosterList = m.list;
      for (const p of m.list) {
        if (p.id !== state.myId) ensureRemote(p.id, p.name, p.team);
        else if (p.team) state.team = p.team;
        if (p.id === state.myId) { state.kills = p.kills; state.deaths = p.deaths; state.score = p.score; }
      }
      // 나간 사람 정리
      const ids = new Set(m.list.map(p => p.id));
      for (const [id, r] of remotes) {
        if (!ids.has(id)) { scene.remove(r.group); remotes.delete(id); }
      }
      refreshLobby(m.count, m.maxPlayers);
      renderScoreboard(rosterList);
      updateHud();
      break;
    }
    case 'left': {
      const r = remotes.get(m.id);
      if (r) { scene.remove(r.group); remotes.delete(m.id); }
      break;
    }
    case 'phase': {
      state.phase = m.phase; state.round = m.round; state.rounds = m.rounds;
      state.phaseEndsAt = m.endsAt;
      if (m.mode) state.gameMode = m.mode;
      if (m.teamScore) state.teamScore = m.teamScore;
      state.serverOffset = m.serverNow - Date.now();
      if (m.phase === 'countdown' || m.phase === 'playing') {
        $('lobby').classList.add('hidden');
        $('final').classList.add('hidden');
        $('hud').classList.remove('hidden');
        if (isTouch) $('touchUI').classList.remove('hidden');
        if (m.phase === 'playing') {
          toggleScoreboard(false);
          sfxCountdown(true);
          sfxRoundStart();
          banner('라운드 ' + m.round + ' 시작! 헤드샷은 한 방!');
          startMusic();
          if (state.alive) lockPointer();
        } else {
          banner('라운드 ' + m.round + ' 준비…', 1500);
        }
      } else if (m.phase === 'break') {
        // 팀 데스매치는 roundEnd에서 점수판을 띄운다
        if (state.gameMode !== 'team') banner('라운드 종료! 쉬는 시간', 1800);
      } else if (m.phase === 'lobby') {
        showLobby();
      }
      updateHud();
      break;
    }
    case 'roundEnd': {
      sfxRoundEnd();
      clearMyBuffs(); // 라운드 넘어가면 버프 초기화
      if (m.teamScore) state.teamScore = m.teamScore;
      rosterList = m.list;
      renderScoreboard(m.list);
      if (state.gameMode === 'team') {
        const w = m.winner === 'red' ? '🔴 RED 라운드 승!'
          : m.winner === 'blue' ? '🔵 BLUE 라운드 승!' : '무승부!';
        banner(w + '  (RED ' + state.teamScore.red + ' : ' + state.teamScore.blue + ' BLUE)', 3200);
        toggleScoreboard(true);
      }
      updateHud();
      break;
    }
    case 'finished': {
      sfxFinished();
      state.phase = 'finished';
      if (m.teamScore) state.teamScore = m.teamScore;
      document.exitPointerLock && document.exitPointerLock();
      toggleScoreboard(false);
      hideSpectate();
      renderFinal(m.ranking);
      $('finalTitle').textContent = state.gameMode === 'team'
        ? (m.winner === 'red' ? '🔴 RED 팀 최종 승리!'
          : m.winner === 'blue' ? '🔵 BLUE 팀 최종 승리!' : '무승부!')
          + ' (RED ' + state.teamScore.red + ' : ' + state.teamScore.blue + ' BLUE)'
        : '게임 종료! 최종 순위';
      $('final').classList.remove('hidden');
      updateHud();
      break;
    }
    case 'snap': {
      for (const a of m.players) {
        const r = ensureRemote(a[0]);
        if (a[8] !== undefined) r.hp = a[8];
        if (a[9] !== undefined) {
          const tm = a[9] === 1 ? 'red' : a[9] === 2 ? 'blue' : null;
          if (tm !== r.team) ensureRemote(a[0], r.name, tm);
        }
        if (a[11] !== undefined) r.buffMask = a[11];
        r.buffer.push({
          t: now, x: a[1] / 100, y: a[2] / 100, z: a[3] / 100,
          yaw: a[4] / 100, flags: a[5], alive: a[6] === 1, frozen: a[7] === 1,
          pitch: (a[10] || 0) / 100,
        });
        if (r.buffer.length > 12) r.buffer.shift();
      }
      break;
    }
    case 'throw': {
      if (m.kind === 'freeze') sfxFreezeThrow(m.x, m.z); else sfxThrow(m.x, m.z);
      spawnProjectile(m.x, m.y, m.z, m.vx, m.vy, m.vz, m.kind, m.id, false);
      const r = remotes.get(m.id);
      if (r) r.throwAnim = 1;
      break;
    }
    case 'hit': {
      snowSplash(m.x, m.y, m.z, m.headshot);
      if (m.target === state.myId) {
        state.hp = m.hp; flashHit(); sfxHurt(); updateHud();
      } else {
        const r = remotes.get(m.target);
        if (r) r.hp = m.hp;
      }
      if (m.attacker === state.myId && m.target !== state.myId) {
        state.score += m.headshot ? 20 : 10;
        showHitMarker(m.headshot);
        sfxHitConfirm(m.headshot);
        if (m.headshot) banner('헤드샷!', 700);
        updateHud();
      }
      break;
    }
    case 'splash':
      snowSplash(m.x, m.y, m.z, false);
      break;
    case 'ko': {
      snowSplash(m.x, m.y, m.z, true);
      sfxDeath(m.victim === state.myId, m.x, m.z);
      if (m.killer === state.myId) sfxKill();
      addKillFeed((m.killerName || '누군가') + (m.headshot ? ' 🎯 ' : ' ❄ ') + (m.victimName || ''));
      if (m.victim === state.myId) {
        state.alive = false; state.hp = 0; state.deaths += 1;
        clearMyBuffs(); // 죽으면 버프 사라짐
        if (state.gameMode === 'team') {
          startSpectate();
        } else {
          state.respawnAt = now + m.respawnInMs;
          $('respawnInfo').classList.remove('hidden');
        }
      } else {
        const r = remotes.get(m.victim);
        if (r) { r.hp = 0; r.alive = false; r.buffMask = 0; r.buffUntil = {}; } // 사라지지 않고 쓰러짐
      }
      if (m.killer === state.myId) { state.kills += 1; state.score += 100; banner('KO!', 900); }
      updateHud();
      break;
    }
    case 'respawn': {
      const r = remotes.get(m.id);
      if (r) { r.group.visible = true; r.hp = 100; r.alive = true; r.fall = 0; }
      break;
    }
    case 'teleport': {
      me.x = m.x; me.z = m.z; me.y = 0; me.vy = 0;
      if (m.yaw !== undefined) { me.yaw = m.yaw; me.pitch = 0; }
      if (m.team !== undefined) state.team = m.team;
      if (m.freezeAmmo !== undefined) state.freezeAmmo = m.freezeAmmo;
      state.hp = m.hp; state.alive = true;
      syncMyBuffs(m.buffs || {}); // 라운드 시작/부활 시 버프 초기화
      state.spectateId = 0;
      $('respawnInfo').classList.add('hidden');
      hideSpectate();
      // 새 라운드 시작 때만 시체 제거 (내 부활 때는 남의 시체 유지)
      if (m.reason === 'round') {
        for (const r of remotes.values()) { r.fall = 0; r.hp = 100; r.alive = true; }
      }
      updateHud();
      break;
    }
    case 'freezeAmmo':
      state.freezeAmmo = m.count;
      updateHud();
      break;
    case 'items':
      clearItemMeshes();
      for (const item of m.list) makeItemMesh(item);
      break;
    case 'itemSpawn':
      makeItemMesh(m.item);
      banner((ITEM_INFO[m.item.kind] || {}).spawn || '아이템 등장!', 1600);
      break;
    case 'itemTaken':
      removeItemMesh(m.id);
      break;
    case 'pickup':
      state.hp = m.hp; state.freezeAmmo = m.freezeAmmo;
      if (m.buffs) syncMyBuffs(m.buffs);
      sfxPickup(m.kind);
      banner((ITEM_INFO[m.kind] || {}).pickup || '아이템 획득!', 1400);
      updateHud();
      break;
    case 'frozen': {
      sfxFrozen();
      state.frozenUntil = now + m.untilMs;
      $('frozenOverlay').classList.remove('hidden');
      setTimeout(() => $('frozenOverlay').classList.add('hidden'), m.untilMs);
      break;
    }
    case 'freezeBoom':
      sfxFreezeBoom(m.x, m.z);
      freezeBoomFx(m.x, m.y, m.z);
      break;
    case 'scoreboard':
      if (m.teamScore) state.teamScore = m.teamScore;
      rosterList = m.list;
      renderScoreboard(m.list);
      const mine = m.list.find(p => p.id === state.myId);
      if (mine) { state.kills = mine.kills; state.deaths = mine.deaths; state.score = mine.score; updateHud(); }
      break;
  }
}

// ============ 팀 데스매치 관전 ============
function aliveTeammates() {
  const list = [];
  for (const [id, r] of remotes) {
    if (r.team === state.team && r.alive && r.cur && r.cur.alive) list.push(id);
  }
  return list;
}
function startSpectate() {
  document.exitPointerLock && document.exitPointerLock();
  const mates = aliveTeammates();
  state.spectateId = mates.length ? mates[0] : 0;
  $('spectateBtn').classList.remove('hidden');
  $('spectateInfo').classList.remove('hidden');
  updateSpectateInfo();
}
function cycleSpectate() {
  const mates = aliveTeammates();
  if (!mates.length) { state.spectateId = 0; updateSpectateInfo(); return; }
  const idx = mates.indexOf(state.spectateId);
  state.spectateId = mates[(idx + 1) % mates.length];
  updateSpectateInfo();
}
function updateSpectateInfo() {
  const el = $('spectateInfo');
  if (state.alive || state.gameMode !== 'team') { el.classList.add('hidden'); return; }
  const r = remotes.get(state.spectateId);
  el.textContent = r
    ? '쓰러졌어요 · ' + r.name + ' 시점 관전 중 (클릭하면 다른 팀원)'
    : '쓰러졌어요 · 살아 있는 팀원이 없어요';
  el.classList.remove('hidden');
}
function hideSpectate() {
  $('spectateInfo').classList.add('hidden');
  $('spectateBtn').classList.add('hidden');
}

function showLobby() {
  $('hud').classList.add('hidden');
  $('touchUI').classList.add('hidden');
  $('lobby').classList.remove('hidden');
  $('roomCodeBig').textContent = state.code;
  refreshLobby();
}
function refreshLobby(count, maxPlayers) {
  const c = count !== undefined ? count : rosterList.length;
  $('lobbyCount').textContent = '접속 ' + c + '명' + (maxPlayers ? ' / ' + maxPlayers + '명' : '');
  $('lobbyMode').textContent = state.gameMode === 'team'
    ? '🔴🔵 팀 데스매치 · 2분 30초 × 5라운드'
    : '❄ 서바이벌 · 1분 30초 × 3라운드';
  const liHtml = (p) => '<li>' + escapeHtml(p.name) + (p.host ? ' 👑 방장' : '') +
    (p.id === state.myId ? ' (나)' : '') + '</li>';
  if (state.gameMode === 'team') {
    // 팀별 명단 + 직접 고르기 버튼
    $('teamSelect').classList.remove('hidden');
    $('lobbyList').classList.add('hidden');
    const reds = rosterList.filter(p => p.team === 'red');
    const blues = rosterList.filter(p => p.team === 'blue');
    $('redList').innerHTML = reds.map(liHtml).join('') || '<li>아직 없어요</li>';
    $('blueList').innerHTML = blues.map(liHtml).join('') || '<li>아직 없어요</li>';
    $('redCount').textContent = '(' + reds.length + '명)';
    $('blueCount').textContent = '(' + blues.length + '명)';
    const redBtn = $('chooseRed'), blueBtn = $('chooseBlue');
    redBtn.classList.toggle('myTeam', state.team === 'red');
    blueBtn.classList.toggle('myTeam', state.team === 'blue');
    redBtn.textContent = '🔴 RED 팀' + (state.team === 'red' ? ' (내 팀)' : '');
    blueBtn.textContent = '🔵 BLUE 팀' + (state.team === 'blue' ? ' (내 팀)' : '');
    // 인원 차이가 2명을 넘어 벌어지면 미리 비활성화 (최종 판정은 서버)
    const diffIf = (team) => Math.abs(
      (reds.length + (team === 'red' ? 1 : -1)) - (blues.length + (team === 'blue' ? 1 : -1)));
    redBtn.disabled = state.team !== 'red' && diffIf('red') > 2;
    blueBtn.disabled = state.team !== 'blue' && diffIf('blue') > 2;
  } else {
    $('teamSelect').classList.add('hidden');
    $('lobbyList').classList.remove('hidden');
    $('lobbyList').innerHTML = rosterList.map(liHtml).join('');
  }
  $('startBtn').classList.toggle('hidden', !state.isHost);
  $('lobbyHint').textContent = state.isHost
    ? '접속 인원을 확인하고 게임 시작을 눌러 주세요. 방 코드를 칠판에 적어 주세요.'
    : '방장이 게임 시작을 누르면 시작돼요.';
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function renderScoreboard(list) {
  const sorted = [...list].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || b.score - a.score);
  $('scoreBody').innerHTML = sorted.map((p, i) =>
    `<tr><td>${i + 1}</td><td>${p.team === 'red' ? '🔴 ' : p.team === 'blue' ? '🔵 ' : ''}${escapeHtml(p.name)}${p.id === state.myId ? ' (나)' : ''}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${p.score}</td></tr>`).join('')
    || '<tr><td colspan="5">아직 없어요</td></tr>';
}
function renderFinal(list) {
  $('finalBody').innerHTML = list.map((p, i) =>
    `<tr><td>${i + 1}</td><td>${p.team === 'red' ? '🔴 ' : p.team === 'blue' ? '🔵 ' : ''}${escapeHtml(p.name)}${p.id === state.myId ? ' (나)' : ''}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${p.score}</td></tr>`).join('');
}
let scoreboardOpen = false;
function toggleScoreboard(force) {
  scoreboardOpen = force !== undefined ? force : !scoreboardOpen;
  if (scoreboardOpen && state.mode === 'solo') renderScoreboard(soloScoreList());
  $('scoreboard').classList.toggle('hidden', !scoreboardOpen);
}
$('scoreBtn').onclick = () => toggleScoreboard();
$('scoreClose').onclick = () => toggleScoreboard(false);

// 메뉴 버튼
$('createBtn').onclick = async () => {
  $('menuError').textContent = '';
  try {
    await wsConnect();
    wsSend({
      t: 'create', name: $('nickname').value, password: $('hostPw').value,
      maxPlayers: parseInt($('maxPlayers').value, 10),
      mode: $('gameMode').value,
    });
  } catch { $('menuError').textContent = '서버에 연결하지 못했어요. 잠시 뒤 다시 해 주세요.'; }
};
$('joinBtn').onclick = async () => {
  $('menuError').textContent = '';
  const code = $('roomCode').value.trim();
  if (!/^\d{4}$/.test(code)) { $('menuError').textContent = '방 코드 4자리를 입력해 주세요.'; return; }
  try {
    await wsConnect();
    wsSend({ t: 'join', name: $('nickname').value, code });
  } catch { $('menuError').textContent = '서버에 연결하지 못했어요. 잠시 뒤 다시 해 주세요.'; }
};
$('startBtn').onclick = () => wsSend({ t: 'start' });
$('chooseRed').onclick = () => wsSend({ t: 'chooseTeam', team: 'red' });
$('chooseBlue').onclick = () => wsSend({ t: 'chooseTeam', team: 'blue' });
$('lobbyLeave').onclick = exitToMenu;
$('exitBtn').onclick = exitToMenu;
$('finalExit').onclick = exitToMenu;
$('finalLobby').onclick = () => { $('final').classList.add('hidden'); showLobby(); };

function exitToMenu() {
  if (state.mode === 'multi') wsSend({ t: 'leave' });
  state.mode = 'menu'; state.phase = 'lobby';
  stopPing();
  clearRemotes();
  clearItemMeshes();
  hideSpectate();
  clearMyBuffs();
  state.spectateId = 0; state.team = null; state.gameMode = 'survival';
  $('killFeed').innerHTML = '';
  soloCleanup();
  stopMusic();
  document.exitPointerLock && document.exitPointerLock();
  $('hud').classList.add('hidden');
  $('touchUI').classList.add('hidden');
  $('lobby').classList.add('hidden');
  $('final').classList.add('hidden');
  toggleScoreboard(false);
  $('menu').classList.remove('hidden');
  if (state.code) $('roomCode').value = state.code; // 다시 입장 쉽게
}

// ============ 혼자 하기 (AI 산타 5라운드) ============
const solo = { santas: [], kills: 0, deaths: 0, itemSeq: -1, nextItemAt: {} };
// 솔로 아이템 생성 주기(초): 멀티와 같은 규칙
const SOLO_ITEM_SEC = { freeze: 30, heal: 20, speed: 25, machine: 25, rainbow: 40, jump: 25 };
function soloScoreList() {
  return [
    { id: -1, name: $('nickname').value || '나', kills: solo.kills, deaths: solo.deaths, score: state.score },
    ...solo.santas.map((s, i) => ({ id: 1000 + i, name: '산타' + (i + 1), kills: s.kills, deaths: s.deaths, score: 0 })),
  ];
}
function soloCleanup() {
  for (const s of solo.santas) scene.remove(s.group);
  solo.santas = [];
  if (state.mode === 'solo') clearItemMeshes();
}
function startSolo() {
  soloCleanup();
  state.mode = 'solo'; state.phase = 'playing'; state.gameMode = 'survival'; state.team = null;
  state.round = 0; state.hp = 100; state.alive = true; state.freezeAmmo = 1;
  clearMyBuffs();
  state.score = 0; state.kills = 0; state.deaths = 0;
  solo.kills = 0; solo.deaths = 0;
  me.x = 0; me.z = 30; me.y = 0; me.yaw = 0; me.pitch = 0;
  $('menu').classList.add('hidden');
  $('hud').classList.remove('hidden');
  if (isTouch) $('touchUI').classList.remove('hidden');
  $('latency').textContent = '';
  startMusic();
  lockPointer();
  soloNextRound();
  updateHud();
}
function soloNextRound() {
  soloCleanup();
  state.round += 1;
  if (state.round > 5) {
    state.phase = 'finished';
    document.exitPointerLock && document.exitPointerLock();
    sfxFinished();
    renderFinal(soloScoreList().sort((a, b) => b.kills - a.kills));
    $('final').classList.remove('hidden');
    banner('5라운드 완료!', 3000);
    return;
  }
  state.hp = 100; state.alive = true; state.freezeAmmo = 1;
  clearMyBuffs(); // 라운드 넘어가면 버프 초기화
  clearItemMeshes();
  solo.nextItemAt = {};
  for (const kind of Object.keys(SOLO_ITEM_SEC)) {
    solo.nextItemAt[kind] = performance.now() + SOLO_ITEM_SEC[kind] * 1000;
  }
  const count = 2 + state.round; // 라운드마다 산타 증가 (3~7명)
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const group = makeCharacter('산타' + (i + 1), i, true);
    const s = {
      group, x: Math.cos(a) * 26, z: Math.sin(a) * 26 - 6, y: 0,
      hp: 100, maxHp: 100, alive: true, kills: 0, deaths: 0, fall: 0,
      strafeDir: Math.random() < 0.5 ? 1 : -1, strafeTimer: 0,
      throwTimer: 1 + Math.random() * 2, frozenUntil: 0, throwAnim: 0,
    };
    group.position.set(s.x, 0, s.z);
    scene.add(group);
    solo.santas.push(s);
  }
  sfxRoundStart();
  banner('라운드 ' + state.round + '/5 · 산타 ' + count + '명! 헤드샷은 한 방!');
  updateHud();
}
$('soloBtn').onclick = startSolo;

function updateSolo(dt, now) {
  if (state.mode !== 'solo' || state.phase !== 'playing') return;
  // 아이템 스폰/획득 (솔로 로컬 판정, 멀티와 같은 규칙)
  for (const kind of Object.keys(SOLO_ITEM_SEC)) {
    if (now >= (solo.nextItemAt[kind] || 0) &&
        ![...itemMeshes.values()].some(i => i.kind === kind)) {
      makeItemMesh({ id: solo.itemSeq--, kind,
        x: (Math.random() - 0.5) * 70, z: (Math.random() - 0.5) * 70 });
      solo.nextItemAt[kind] = now + SOLO_ITEM_SEC[kind] * 1000;
      banner(ITEM_INFO[kind].spawn, 1500);
    }
  }
  if (state.alive) {
    for (const [id, it] of [...itemMeshes]) {
      if (Math.hypot(me.x - it.x, me.z - it.z) > 1.4) continue;
      if (it.kind === 'freeze' && state.freezeAmmo > 0) continue;
      if (it.kind === 'heal' && state.hp >= 100) continue;
      removeItemMesh(id); // 먹으면 사라짐
      solo.nextItemAt[it.kind] = now + SOLO_ITEM_SEC[it.kind] * 1000;
      if (it.kind === 'freeze') state.freezeAmmo = 1;
      else if (it.kind === 'heal') state.hp = Math.min(100, state.hp + 20);
      else state.buffs[it.kind] = now + ITEM_INFO[it.kind].buffSec * 1000;
      sfxPickup(it.kind);
      banner(ITEM_INFO[it.kind].pickup, 1300);
      updateHud();
    }
  }
  let aliveCount = 0;
  for (const s of solo.santas) {
    drawHpBar(s.group.userData.hpBar, Math.max(0, Math.round(s.hp)), s.maxHp);
    if (!s.alive) {
      // 쓰러진 채로 남음 (다음 라운드에 제거), 걷기 모션 정지
      stopWalkAnim(s.group);
      s.fall = Math.min(1, s.fall + dt * 3.2);
      s.group.rotation.x = -s.fall * Math.PI / 2 * 0.92;
      s.group.position.y = s.fall * 0.35;
      if (s.group.userData.hpBar) s.group.userData.hpBar.visible = false;
      continue;
    }
    aliveCount++;
    if (now < s.frozenUntil) { updateWalkAnim(s.group, 0, dt, 0); continue; }
    const dx = me.x - s.x, dz = me.z - s.z;
    const dist = Math.hypot(dx, dz);
    s.group.rotation.y = Math.atan2(dx, dz);
    // 거리 유지 + 좌우 움직임
    s.strafeTimer -= dt;
    if (s.strafeTimer <= 0) { s.strafeDir *= -1; s.strafeTimer = 1.2 + Math.random() * 1.6; }
    const speed = 3.2 + state.round * 0.35;
    let mx = 0, mz = 0;
    if (dist > 17) { mx += dx / dist; mz += dz / dist; }
    else if (dist < 9) { mx -= dx / dist; mz -= dz / dist; }
    mx += (-dz / (dist || 1)) * s.strafeDir * 0.8;
    mz += (dx / (dist || 1)) * s.strafeDir * 0.8;
    const ml = Math.hypot(mx, mz) || 1;
    s.x += mx / ml * speed * dt;
    s.z += mz / ml * speed * dt;
    const rr = Math.hypot(s.x, s.z);
    if (rr > MAP_RADIUS - 2) { s.x *= (MAP_RADIUS - 2) / rr; s.z *= (MAP_RADIUS - 2) / rr; }
    s.group.position.set(s.x, 0, s.z);
    if (s.throwAnim > 0) {
      s.throwAnim = Math.max(0, s.throwAnim - dt * 3.2);
      s.group.userData.armR.rotation.x = -Math.sin(s.throwAnim * Math.PI) * 2.2;
    }
    updateWalkAnim(s.group, speed, dt, s.throwAnim);
    // 산타 투척
    s.throwTimer -= dt;
    if (s.throwTimer <= 0 && state.alive && dist < 42) {
      s.throwTimer = Math.max(0.9, 2.4 - state.round * 0.25) * (0.7 + Math.random() * 0.7);
      s.throwAnim = 1;
      const lead = dist / 24;
      const tx = me.x + (Math.random() - 0.5) * 2.4;
      const tz = me.z + (Math.random() - 0.5) * 2.4;
      const ty = me.y + 1.25;
      const vx = (tx - s.x) / lead, vz = (tz - s.z) / lead;
      const vy = (ty - 1.55) / lead + 9 * lead; // 중력 보상
      sfxThrow(s.x, s.z);
      spawnProjectile(s.x, 1.55, s.z, vx, vy, vz, 'snow', 1000, false);
    }
  }
  if (aliveCount === 0 && state.phase === 'playing') {
    sfxRoundEnd();
    state.phase = 'break';
    banner(state.round >= 5 ? '마지막 라운드 클리어!' : '라운드 클리어! 다음 라운드 준비…', 2400);
    setTimeout(() => { if (state.mode === 'solo') { state.phase = 'playing'; soloNextRound(); } }, 2400);
  }
}
function soloHitPlayer(dmg) {
  if (!state.alive) return;
  if (hasBuff('rainbow')) return; // 레인보우 무적 중 데미지 무효
  state.hp -= dmg;
  flashHit();
  sfxHurt();
  snowSplash(me.x, me.y + 1.2, me.z, false);
  if (state.hp <= 0) {
    state.alive = false; state.deaths += 1; solo.deaths += 1;
    clearMyBuffs(); // 죽으면 버프 사라짐
    sfxDeath(true);
    state.respawnAt = performance.now() + 5000; // 5초 뒤 부활
    addKillFeed('산타 ❄ ' + ($('nickname').value || '나'));
    $('respawnInfo').classList.remove('hidden');
  }
  updateHud();
}

// ============ 이동 / 물리 ============
function collide(x, z) {
  for (const c of colliders) {
    if (Math.abs(x - c.x) < c.hw && Math.abs(z - c.z) < c.hd) return true;
  }
  return false;
}
function updateMe(dt, now) {
  const canMove = state.phase === 'playing' && state.alive && now >= state.frozenUntil;
  me.crouch = !!(keys['ControlLeft'] || keys['ControlRight'] || touchCrouch);
  let fwd = 0, strafe = 0;
  if (canMove) {
    if (keys['KeyW'] || keys['ArrowUp']) fwd += 1;
    if (keys['KeyS'] || keys['ArrowDown']) fwd -= 1;
    if (keys['KeyA'] || keys['ArrowLeft']) strafe -= 1;
    if (keys['KeyD'] || keys['ArrowRight']) strafe += 1;
    fwd += -joyVec.y; strafe += joyVec.x;
  }
  const len = Math.hypot(fwd, strafe);
  if (len > 1) { fwd /= len; strafe /= len; }
  const running = keys['ShiftLeft'] || keys['ShiftRight'];
  let speed = me.crouch ? 2.6 : running ? 8.2 : 5.4;
  if (hasBuff('speed', now)) speed *= 2; // 스피드 쿠키맨: 이동 속도 2배
  const sin = Math.sin(me.yaw), cos = Math.cos(me.yaw);
  const vx = (-sin * fwd + cos * strafe) * speed;
  const vz = (-cos * fwd - sin * strafe) * speed;
  let nx = me.x + vx * dt, nz = me.z + vz * dt;
  if (!collide(nx, me.z)) me.x = nx;
  if (!collide(me.x, nz)) me.z = nz;
  const rr = Math.hypot(me.x, me.z);
  if (rr > MAP_RADIUS - 0.6) {
    me.x *= (MAP_RADIUS - 0.6) / rr;
    me.z *= (MAP_RADIUS - 0.6) / rr;
  }
  // 점프/중력
  if (canMove && keys['Space'] && me.grounded && !me.crouch) {
    // 점프 쿠키맨: 높이 3배 (높이는 속도의 제곱에 비례하므로 sqrt(3)배)
    me.vy = 6.4 * (hasBuff('jump', now) ? Math.sqrt(3) : 1);
    me.grounded = false;
  }
  me.vy -= 18 * dt;
  me.y += me.vy * dt;
  if (me.y <= 0) { me.y = 0; me.vy = 0; me.grounded = true; }
  me.flags = (running && len > 0.1 ? 1 : 0) | (me.crouch ? 2 : 0) | (!me.grounded ? 4 : 0);
  // 꾹 누르면 연속 투척 (머신건 버프 중엔 더 빠르게)
  if (mouseDownAt && now - mouseDownAt > (hasBuff('machine', now) ? 110 : 320)) tryThrow('snow');
  // 카메라 (팀 데스매치 사망 시 팀원 시점 관전)
  camera.rotation.order = 'YXZ';
  const spectating = state.mode === 'multi' && state.gameMode === 'team' && !state.alive;
  if (spectating) {
    let target = remotes.get(state.spectateId);
    if (!target || !target.cur || !target.cur.alive) {
      const mates = aliveTeammates();
      state.spectateId = mates.length ? mates[0] : 0;
      target = remotes.get(state.spectateId);
      updateSpectateInfo();
    }
    if (target && target.cur) {
      camera.position.set(target.cur.x, target.cur.y + EYE, target.cur.z);
      camera.rotation.y = target.cur.yaw;
      camera.rotation.x = target.cur.pitch || 0;
    } else {
      camera.position.set(me.x, me.y + 7, me.z + 9);
      camera.lookAt(me.x, 0.5, me.z);
    }
    camera.rotation.z = 0;
  } else {
    const eyeY = me.y + (me.crouch ? 1.12 : EYE);
    camera.position.set(me.x, eyeY, me.z);
    camera.rotation.y = me.yaw;
    camera.rotation.x = me.pitch;
    camera.rotation.z = 0; // 메뉴 카메라 lookAt이 남긴 기울기 제거
  }
  // 1인칭 팔 던지는 모션 + 흔들림
  if (throwAnim > 0) throwAnim = Math.max(0, throwAnim - dt * 3.4);
  const swing = Math.sin(throwAnim * Math.PI);
  viewArm.rotation.x = -swing * 1.5;
  viewArm.position.z = -0.65 - swing * 0.18;
  const bobRate = hasBuff('speed', now) ? 65 : running ? 95 : 130; // 빠를수록 팔 흔들림도 빠르게
  viewArm.position.y = -0.42 + (len > 0.1 && me.grounded ? Math.sin(now / bobRate) * 0.018 : 0);
  viewArm.userData.ball.visible = throwAnim < 0.55;
  viewArm.visible = state.mode !== 'menu' && state.alive;
}

// 원격 플레이어 보간 (100ms 뒤 시점으로 부드럽게)
function updateRemotes(dt, now) {
  const renderT = now - 110;
  for (const r of remotes.values()) {
    const buf = r.buffer;
    if (!buf.length) continue;
    let a = buf[0], b = buf[buf.length - 1];
    for (let i = 0; i < buf.length - 1; i++) {
      if (buf[i].t <= renderT && buf[i + 1].t >= renderT) { a = buf[i]; b = buf[i + 1]; break; }
    }
    const span = Math.max(1, b.t - a.t);
    const t = Math.max(0, Math.min(1, (renderT - a.t) / span));
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    const z = a.z + (b.z - a.z) * t;
    let dyaw = b.yaw - a.yaw;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    const yaw = a.yaw + dyaw * t;
    const moveDist = Math.hypot(b.x - a.x, b.z - a.z);
    const moving = moveDist > 0.02;
    // 버퍼 구간 거리/시간으로 실제 이동 속도 추정 (걷기 모션 주기용)
    const moveSpeed = span > 0 ? Math.min(20, moveDist / (span / 1000)) : 0;
    r.alive = b.alive;
    r.cur = { x, y, z, yaw, pitch: b.pitch || 0, alive: b.alive };
    r.group.rotation.y = yaw + Math.PI; // 캐릭터 앞면(+z)이 시선 방향을 향하게
    if (!b.alive) {
      // 죽으면 사라지지 않고 쓰러져 있음 (다음 라운드 teleport에서 제거), 모션 정지
      stopWalkAnim(r.group);
      if (r.group.userData.rainbowAura) r.group.userData.rainbowAura.visible = false;
      r.fall = Math.min(1, (r.fall || 0) + 0.06);
      r.group.rotation.x = -r.fall * Math.PI / 2 * 0.92;
      r.group.position.set(x, y + r.fall * 0.35, z);
      r.group.scale.y = 1;
      if (r.group.userData.hpBar) r.group.userData.hpBar.visible = false;
      if (r.group.userData.nameSprite) r.group.userData.nameSprite.visible = false;
    } else {
      r.fall = 0;
      r.group.rotation.x = 0;
      r.group.position.set(x, y, z);
      r.group.scale.y = (b.flags & 2) ? 0.72 : 1; // 엄폐 시 낮아짐
      if (r.group.userData.hpBar) r.group.userData.hpBar.visible = true;
      if (r.group.userData.nameSprite) r.group.userData.nameSprite.visible = true;
      // 레인보우 무적 반짝임
      const aura = r.group.userData.rainbowAura;
      if (aura) {
        const rainbow = (r.buffMask & 4) !== 0 ||
          (r.buffUntil.rainbow && r.buffUntil.rainbow > now);
        aura.visible = !!rainbow;
        if (rainbow) {
          aura.material.color.setHSL((now / 550) % 1, 0.9, 0.65);
          aura.material.opacity = 0.26 + Math.sin(now / 90) * 0.12;
          aura.rotation.y = now / 300;
        }
      }
    }
    drawHpBar(r.group.userData.hpBar, Math.max(0, Math.round(r.hp)), 100);
    r.group.visible = true;
    if (r.throwAnim > 0) {
      r.throwAnim = Math.max(0, r.throwAnim - dt * 3.2);
      r.group.userData.armR.rotation.x = -Math.sin(r.throwAnim * Math.PI) * 2.2;
    }
    // 걷기 모션: 얼어 있으면 정지, 아니면 실제 이동 속도 반영
    // (달리기·스피드 버프는 위치 변화가 커서 자동으로 빨라짐)
    if (b.alive) updateWalkAnim(r.group, b.frozen ? 0 : moveSpeed, dt, r.throwAnim);
  }
}

// 선분-점 최소 거리 (솔로 스윕 판정)
function segPointDist(a, b, px, py, pz) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const len2 = abx * abx + aby * aby + abz * abz || 1e-9;
  let t = ((px - a.x) * abx + (py - a.y) * aby + (pz - a.z) * abz) / len2;
  t = Math.max(0, Math.min(1, t));
  const dx = a.x + abx * t - px, dy = a.y + aby * t - py, dz = a.z + abz * t - pz;
  return Math.hypot(dx, dy, dz);
}
function sweepHitLocal(prev, cur, x, y, z, crouch) {
  const headY = y + (crouch ? 1.18 : 1.58);
  if (segPointDist(prev, cur, x, headY, z) <= 0.34) return { headshot: true };
  // 몸통 축을 따라 여러 점 검사 (캡슐 근사)
  const top = y + (crouch ? 0.95 : 1.32);
  for (let i = 0; i <= 4; i++) {
    const yy = y + 0.25 + (top - y - 0.25) * (i / 4);
    if (segPointDist(prev, cur, x, yy, z) <= 0.58) return { headshot: false };
  }
  return null;
}

// 투사체 이동 + 솔로 모드 충돌
function updateProjectiles(dt, now) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    const prevPos = p.mesh.position.clone();
    p.vy -= 18 * dt;
    p.mesh.position.x += p.vx * dt;
    p.mesh.position.y += p.vy * dt;
    p.mesh.position.z += p.vz * dt;
    const pos = p.mesh.position;
    let dead = pos.y <= 0.05 || now - p.born > 4000;
    if (state.mode === 'solo' && !dead) {
      if (p.owner === -1) { // 내가 던진 것 -> 산타 판정
        for (const s of solo.santas) {
          if (!s.alive) continue;
          const hit = sweepHitLocal(prevPos, pos, s.x, 0, s.z, false);
          if (hit) {
            dead = true;
            if (p.kind === 'freeze') {
              sfxFreezeBoom(pos.x, pos.z);
              freezeBoomFx(pos.x, pos.y, pos.z);
              for (const s2 of solo.santas) {
                if (s2.alive && Math.hypot(s2.x - pos.x, s2.z - pos.z) < 3.2) {
                  s2.frozenUntil = now + 2500;
                  soloDamageSanta(s2, 6, false, pos);
                }
              }
            } else {
              soloDamageSanta(s, hit.headshot ? 100 : 20, hit.headshot, pos);
            }
            break;
          }
        }
      } else { // 산타가 던진 것 -> 나 판정
        if (state.alive && sweepHitLocal(prevPos, pos, me.x, me.y, me.z, me.crouch)) {
          dead = true;
          soloHitPlayer(9 + state.round * 2);
        }
      }
    }
    if (dead) {
      if (p.kind === 'freeze' && state.mode === 'solo' && p.owner === -1 && pos.y <= 0.05) {
        sfxFreezeBoom(pos.x, pos.z);
        freezeBoomFx(pos.x, 0.3, pos.z);
        for (const s2 of solo.santas) {
          if (s2.alive && Math.hypot(s2.x - pos.x, s2.z - pos.z) < 3.2) {
            s2.frozenUntil = now + 2500;
            soloDamageSanta(s2, 6, false, pos);
          }
        }
      }
      if (pos.y <= 0.05) snowSplash(pos.x, 0.15, pos.z, false);
      scene.remove(p.mesh);
      projectiles.splice(i, 1);
    }
  }
}
function soloDamageSanta(s, dmg, headshot, hitPos) {
  if (!s.alive) return;
  s.hp -= dmg;
  state.score += headshot ? 20 : 10;
  showHitMarker(headshot);
  sfxHitConfirm(headshot);
  snowSplash(hitPos ? hitPos.x : s.x, hitPos ? hitPos.y : 1.1, hitPos ? hitPos.z : s.z, headshot);
  if (headshot) banner('헤드샷!', 700);
  if (s.hp <= 0) {
    s.hp = 0;
    s.alive = false; s.deaths += 1;
    solo.kills += 1; state.kills += 1; state.score += 100;
    sfxDeath(false, s.x, s.z);
    sfxKill();
    addKillFeed(($('nickname').value || '나') + (headshot ? ' 🎯 ' : ' ❄ ') + '산타');
    banner('산타 KO!', 900);
  }
  updateHud();
}

// 위치 전송 (20Hz)
let lastStateSent = 0;
function sendState(now) {
  if (state.mode !== 'multi') return;
  if (now - lastStateSent < 50) return;
  lastStateSent = now;
  wsSend({
    t: 'state',
    x: Math.round(me.x * 100) / 100, y: Math.round(me.y * 100) / 100,
    z: Math.round(me.z * 100) / 100,
    yaw: Math.round(me.yaw * 100) / 100, pitch: Math.round(me.pitch * 100) / 100,
    flags: me.flags || 0,
  });
}

// HUD 타이머/카운트다운
let lastCountdownSec = -1;
function updateTimers(now) {
  if (state.mode === 'multi' &&
      (state.phase === 'playing' || state.phase === 'break' || state.phase === 'countdown')) {
    const remainMs = state.phaseEndsAt - (Date.now() + state.serverOffset);
    const sec = Math.max(0, Math.ceil(remainMs / 1000));
    $('timer').textContent = Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
    if (state.phase === 'countdown') {
      if (sec !== lastCountdownSec && sec > 0) { lastCountdownSec = sec; sfxCountdown(false); }
      $('bigCount').textContent = sec > 0 ? sec : '시작!';
      $('bigCount').classList.remove('hidden');
      $('roundInfo').textContent = '라운드 ' + state.round + '/' + state.rounds + ' 준비';
    } else if (state.phase === 'break') {
      $('bigCount').textContent = sec;
      $('bigCount').classList.remove('hidden');
      $('roundInfo').textContent = '쉬는 시간 · 다음 라운드 ' + (state.round + 1) + '/' + state.rounds;
    } else {
      lastCountdownSec = -1;
      $('bigCount').classList.add('hidden');
    }
  } else if (state.mode === 'solo') {
    $('timer').textContent = '';
    $('bigCount').classList.add('hidden');
  }
  // 부활 카운트
  if (!state.alive && state.mode !== 'menu') {
    const sec = Math.max(0, Math.ceil((state.respawnAt - now) / 1000));
    if (state.gameMode === 'team' && state.mode === 'multi') {
      $('respawnInfo').classList.add('hidden');
    } else {
      $('respawnInfo').textContent = '쓰러졌어요! ' + sec + '초 뒤 부활';
    }
    if (state.mode === 'solo' && now >= state.respawnAt) {
      state.alive = true; state.hp = 100; state.freezeAmmo = 1;
      me.x = 0; me.z = 30; me.y = 0;
      $('respawnInfo').classList.add('hidden');
      updateHud();
    }
  }
}

// ============ 메인 루프 ============
let lastFrame = performance.now();
function loop() {
  requestAnimationFrame(loop);
  const now = performance.now();
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  if (state.mode === 'menu') {
    // 메뉴 배경: 설원을 천천히 도는 카메라
    const t = now / 14000;
    camera.position.set(Math.cos(t) * 34, 9, Math.sin(t) * 34);
    camera.lookAt(0, 2.5, 0);
    viewArm.visible = false;
  } else {
    updateMe(dt, now);
    updateRemotes(dt, now);
    updateSolo(dt, now);
    sendState(now);
    updateTimers(now);
  }
  updateProjectiles(dt, now);
  updateBuffHud(now);
  updateItemMeshes(now);
  updateSplashFx(dt, now);
  // 눈 내리기
  const pos = snowPoints.geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let y = pos.getY(i) - dt * 2.4;
    if (y < 0) y = 40;
    pos.setY(i, y);
  }
  pos.needsUpdate = true;
  renderer.render(scene, camera);
}
loop();
updateHud();

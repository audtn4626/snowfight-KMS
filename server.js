// 온라인 눈싸움 — 웹소켓 게임 서버
// 정적 파일(public/) 서빙 + ws 웹소켓 실시간 동기화를 한 프로세스에서 처리한다.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
// HOST_PASSWORD를 설정하면 방 만들 때 그 비밀번호와 일치해야 한다.
// 설정하지 않으면 방장이 방을 만들 때 입력한 비밀번호(4자 이상)가 그 방의 방장 비밀번호가 된다.
const HOST_PASSWORD = process.env.HOST_PASSWORD || '';

// 게임 규칙 (테스트용으로 환경변수로 줄일 수 있다)
const ROUNDS = parseInt(process.env.GAME_ROUNDS || '3', 10);
const ROUND_SEC = parseFloat(process.env.GAME_ROUND_SEC || '180'); // 라운드당 3분
const BREAK_SEC = parseFloat(process.env.GAME_BREAK_SEC || '5');    // 라운드 사이 쉬는 시간 5초
const RESPAWN_SEC = 5;          // 죽으면 5초 뒤 부활
const FREEZE_COOLDOWN_MS = 10000; // 빙결탄 쿨타임 10초
const TICK_HZ = 20;             // 서버 틱 / 위치 브로드캐스트
const MAP_RADIUS = 55;
const MAX_HP = 100;
const SNOW_DMG = 12;            // 눈덩이 피해 (헤드샷 2배 = 24)
const FREEZE_DMG = 6;
const FREEZE_RADIUS = 3.2;      // 빙결탄 폭발 반경
const FREEZE_TIME_MS = 2500;    // 얼어붙는 시간
const INTEREST_RADIUS = 70;     // 이 거리 안의 플레이어만 전송 (100명 최적화)
const INTEREST_MAX = 40;        // 한 번에 보내는 최대 인원 (가까운 순)
const EMPTY_ROOM_TTL_MS = 45 * 60 * 1000; // 빈 방 유지 45분

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (urlPath === '/healthz') { res.writeHead(200); return res.end('ok'); }
  if (urlPath === '/') urlPath = '/index.html';
  const publicDir = path.join(__dirname, 'public');
  const filePath = path.join(publicDir, path.normalize(urlPath));
  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403); return res.end('forbidden');
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      // 업로드 과정에서 public 폴더가 풀려 파일이 루트에 있는 경우도 서빙한다
      const rootPath = path.join(__dirname, path.normalize(urlPath));
      if (!rootPath.startsWith(__dirname)) { res.writeHead(403); return res.end('forbidden'); }
      return fs.readFile(rootPath, (err2, data2) => {
        if (err2) {
          // vendor/ 등 하위 폴더가 풀린 경우 파일명만으로 루트에서 찾는다
          const basePath = path.join(__dirname, path.basename(urlPath));
          return fs.readFile(basePath, (err3, data3) => {
            if (err3) { res.writeHead(404); return res.end('not found'); }
            res.writeHead(200, {
              'Content-Type': MIME[path.extname(basePath)] || 'application/octet-stream',
              'Cache-Control': 'public, max-age=86400',
            });
            res.end(data3);
          });
        }
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(rootPath)] || 'application/octet-stream',
          'Cache-Control': urlPath.endsWith('.html') ? 'no-cache' : 'public, max-age=86400',
        });
        res.end(data2);
      });
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream',
      'Cache-Control': urlPath.endsWith('.html') ? 'no-cache' : 'public, max-age=86400',
    });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });

// ---------- 방 / 플레이어 상태 ----------
const rooms = new Map(); // code -> room
let nextPlayerId = 1;

function makeCode() {
  for (let i = 0; i < 100; i++) {
    const code = String(Math.floor(1000 + Math.random() * 9000));
    if (!rooms.has(code)) return code;
  }
  return String(Date.now() % 10000).padStart(4, '0');
}

function spawnPoint(room) {
  // 스폰 분산: 원형으로 퍼뜨리고 겹침을 피한다
  for (let i = 0; i < 20; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 12 + Math.random() * (MAP_RADIUS - 20);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    let ok = true;
    for (const p of room.players.values()) {
      if (p.alive && (p.x - x) ** 2 + (p.z - z) ** 2 < 9) { ok = false; break; }
    }
    if (ok) return { x, z };
  }
  return { x: 0, z: 0 };
}

function newPlayer(ws, name) {
  return {
    id: nextPlayerId++,
    ws, name,
    x: 0, y: 0, z: 0, yaw: 0, pitch: 0,
    flags: 0, // bit0: 달리기, bit1: 엄폐(앉기), bit2: 점프 중
    hp: MAX_HP, alive: true,
    kills: 0, deaths: 0, score: 0,
    frozenUntil: 0, respawnAt: 0,
    lastThrowAt: 0, lastFreezeAt: 0,
    room: null, isHost: false,
  };
}

function send(ws, obj) {
  if (ws.readyState === 1) ws.send(JSON.stringify(obj));
}

function broadcast(room, obj, exceptId) {
  const msg = JSON.stringify(obj);
  for (const p of room.players.values()) {
    if (p.id !== exceptId && p.ws.readyState === 1) p.ws.send(msg);
  }
}

function roster(room) {
  return [...room.players.values()].map(p => ({
    id: p.id, name: p.name, host: p.isHost,
    kills: p.kills, deaths: p.deaths, score: p.score,
  }));
}

function ranking(room) {
  return roster(room).sort((a, b) =>
    b.kills - a.kills || a.deaths - b.deaths || b.score - a.score);
}

function phaseMsg(room) {
  return {
    t: 'phase', phase: room.phase, round: room.round, rounds: ROUNDS,
    endsAt: room.phaseEndsAt, serverNow: Date.now(),
  };
}

function setPhase(room, phase, seconds) {
  room.phase = phase;
  room.phaseEndsAt = Date.now() + seconds * 1000;
  broadcast(room, phaseMsg(room));
  if (phase === 'playing' || phase === 'break') {
    // 라운드 시작/쉬는 시간 진입 시 전원 체력 회복 + 위치 재배치(플레이 시작 때만)
    if (phase === 'playing') {
      for (const p of room.players.values()) {
        const s = spawnPoint(room);
        p.x = s.x; p.z = s.z; p.y = 0; p.hp = MAX_HP; p.alive = true; p.frozenUntil = 0;
        send(p.ws, { t: 'teleport', x: p.x, z: p.z, hp: p.hp });
      }
    }
  }
}

function startGame(room) {
  for (const p of room.players.values()) { p.kills = 0; p.deaths = 0; p.score = 0; }
  room.round = 1;
  room.projectiles = [];
  broadcast(room, { t: 'scoreboard', list: ranking(room) });
  setPhase(room, 'playing', ROUND_SEC);
}

function advancePhase(room) {
  if (room.phase === 'playing') {
    if (room.round >= ROUNDS) {
      room.phase = 'finished';
      room.phaseEndsAt = 0;
      broadcast(room, { t: 'finished', ranking: ranking(room) });
      broadcast(room, phaseMsg(room));
    } else {
      setPhase(room, 'break', BREAK_SEC);
    }
  } else if (room.phase === 'break') {
    room.round += 1;
    setPhase(room, 'playing', ROUND_SEC);
  }
}

function joinRoom(player, room, isHost) {
  player.room = room;
  player.isHost = isHost;
  const s = spawnPoint(room);
  player.x = s.x; player.z = s.z;
  room.players.set(player.id, player);
  room.emptySince = 0;
  const pm = phaseMsg(room);
  send(player.ws, {
    t: 'joined', code: room.code, id: player.id, host: isHost,
    maxPlayers: room.maxPlayers, x: player.x, z: player.z,
    phase: pm.phase, round: pm.round, rounds: pm.rounds, endsAt: pm.endsAt,
  });
  broadcast(room, { t: 'roster', list: roster(room), count: room.players.size, maxPlayers: room.maxPlayers });
}

function leaveRoom(player) {
  const room = player.room;
  if (!room) return;
  room.players.delete(player.id);
  player.room = null;
  broadcast(room, { t: 'left', id: player.id });
  broadcast(room, { t: 'roster', list: roster(room), count: room.players.size, maxPlayers: room.maxPlayers });
  if (room.players.size === 0) room.emptySince = Date.now();
  // 방장이 나가면 남은 사람 중 한 명이 방장이 된다 (게임이 멈추지 않게)
  if (player.isHost && room.players.size > 0) {
    const next = room.players.values().next().value;
    next.isHost = true;
    send(next.ws, { t: 'hostChanged', host: true });
    broadcast(room, { t: 'roster', list: roster(room), count: room.players.size, maxPlayers: room.maxPlayers });
  }
  player.isHost = false;
}

// ---------- 피격 처리 ----------
function damage(room, target, attacker, dmg, headshot) {
  if (!target.alive || room.phase !== 'playing') return;
  target.hp -= dmg;
  if (attacker && attacker !== target) attacker.score += headshot ? 20 : 10;
  broadcast(room, {
    t: 'hit', target: target.id, attacker: attacker ? attacker.id : 0,
    dmg, hp: Math.max(0, target.hp), headshot: !!headshot,
  });
  if (target.hp <= 0) {
    target.alive = false;
    target.deaths += 1;
    target.respawnAt = Date.now() + RESPAWN_SEC * 1000;
    if (attacker && attacker !== target) { attacker.kills += 1; attacker.score += 100; }
    broadcast(room, {
      t: 'ko', killer: attacker ? attacker.id : 0, victim: target.id,
      respawnInMs: RESPAWN_SEC * 1000,
    });
    broadcast(room, { t: 'scoreboard', list: ranking(room) });
  }
}

// ---------- 서버 틱: 투사체 물리 + 스냅샷 브로드캐스트 ----------
function tickRoom(room, now, dt) {
  // 단계 전환
  if ((room.phase === 'playing' || room.phase === 'break') && now >= room.phaseEndsAt) {
    advancePhase(room);
  }
  // 부활
  for (const p of room.players.values()) {
    if (!p.alive && room.phase === 'playing' && now >= p.respawnAt) {
      const s = spawnPoint(room);
      p.x = s.x; p.z = s.z; p.y = 0; p.hp = MAX_HP; p.alive = true; p.frozenUntil = 0;
      send(p.ws, { t: 'teleport', x: p.x, z: p.z, hp: p.hp });
      broadcast(room, { t: 'respawn', id: p.id });
    }
  }
  // 투사체
  if (room.phase === 'playing' && room.projectiles.length) {
    const alive = [];
    for (const pr of room.projectiles) {
      pr.vy -= 18 * dt; // 중력
      pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.z += pr.vz * dt;
      let dead = false;
      if (pr.y <= 0 || now - pr.born > 4000) {
        dead = true;
        if (pr.kind === 'freeze') explodeFreeze(room, pr);
      } else {
        for (const p of room.players.values()) {
          if (p.id === pr.owner || !p.alive) continue;
          const dx = p.x - pr.x, dz = p.z - pr.z;
          const distSq = dx * dx + dz * dz;
          const crouch = (p.flags & 2) !== 0;
          const headY = p.y + (crouch ? 1.05 : 1.55);
          const bodyTop = p.y + (crouch ? 0.95 : 1.35);
          if (distSq < 0.45 * 0.45 && pr.y > p.y && pr.y < headY + 0.25) {
            dead = true;
            const attacker = room.players.get(pr.owner);
            if (pr.kind === 'freeze') {
              explodeFreeze(room, pr);
            } else {
              const headshot = pr.y >= bodyTop;
              damage(room, p, attacker, headshot ? SNOW_DMG * 2 : SNOW_DMG, headshot);
            }
            break;
          }
        }
      }
      if (!dead) alive.push(pr);
    }
    room.projectiles = alive;
  }
  // 위치 스냅샷 (가까운 플레이어만, 좌표 양자화)
  if (room.players.size > 1 && (room.phase === 'playing' || room.phase === 'break' || room.phase === 'lobby')) {
    const list = [...room.players.values()];
    for (const me of list) {
      const near = [];
      for (const p of list) {
        if (p.id === me.id) continue;
        const dx = p.x - me.x, dz = p.z - me.z;
        const d2 = dx * dx + dz * dz;
        if (d2 <= INTEREST_RADIUS * INTEREST_RADIUS) near.push([d2, p]);
      }
      near.sort((a, b) => a[0] - b[0]);
      const arr = near.slice(0, INTEREST_MAX).map(([, p]) => [
        p.id,
        Math.round(p.x * 100), Math.round(p.y * 100), Math.round(p.z * 100),
        Math.round(p.yaw * 100), p.flags, p.alive ? 1 : 0,
        p.frozenUntil > now ? 1 : 0,
      ]);
      if (me.ws.readyState === 1) {
        me.ws.send(JSON.stringify({ t: 'snap', now, players: arr }));
      }
    }
  }
}

function explodeFreeze(room, pr) {
  const attacker = room.players.get(pr.owner);
  broadcast(room, { t: 'freezeBoom', x: pr.x, y: Math.max(0.3, pr.y), z: pr.z });
  for (const p of room.players.values()) {
    if (p.id === pr.owner || !p.alive) continue;
    const dx = p.x - pr.x, dz = p.z - pr.z, dy = (p.y + 0.9) - pr.y;
    if (dx * dx + dz * dz + dy * dy <= FREEZE_RADIUS * FREEZE_RADIUS) {
      p.frozenUntil = Date.now() + FREEZE_TIME_MS;
      damage(room, p, attacker, FREEZE_DMG, false);
      send(p.ws, { t: 'frozen', untilMs: FREEZE_TIME_MS });
    }
  }
}

let lastTick = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.1, (now - lastTick) / 1000);
  lastTick = now;
  for (const [code, room] of rooms) {
    if (room.players.size === 0) {
      if (room.emptySince && now - room.emptySince > EMPTY_ROOM_TTL_MS) rooms.delete(code);
      continue;
    }
    tickRoom(room, now, dt);
  }
}, 1000 / TICK_HZ);

// ---------- 접속 처리 ----------
wss.on('connection', (ws) => {
  const player = newPlayer(ws, '눈사람');
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    const now = Date.now();
    switch (m.t) {
      case 'ping':
        send(ws, { t: 'pong', c: m.c, s: now });
        break;

      case 'create': {
        if (player.room) leaveRoom(player);
        const pw = String(m.password || '');
        if (HOST_PASSWORD && pw !== HOST_PASSWORD) {
          return send(ws, { t: 'error', msg: '방장 비밀번호가 틀렸어요.' });
        }
        if (!HOST_PASSWORD && pw.length < 4) {
          return send(ws, { t: 'error', msg: '방장 비밀번호를 4자 이상 입력해 주세요.' });
        }
        player.name = sanitizeName(m.name);
        const code = makeCode();
        const room = {
          code, password: pw,
          maxPlayers: clampMax(m.maxPlayers),
          players: new Map(), projectiles: [],
          phase: 'lobby', round: 0, phaseEndsAt: 0, emptySince: 0,
        };
        rooms.set(code, room);
        joinRoom(player, room, true);
        break;
      }

      case 'join': {
        if (player.room) leaveRoom(player);
        const room = rooms.get(String(m.code || '').trim());
        if (!room) return send(ws, { t: 'error', msg: '그 방 코드를 가진 방이 없어요. 코드를 다시 확인해 주세요.' });
        if (room.players.size >= room.maxPlayers) {
          return send(ws, { t: 'error', msg: '방이 가득 찼어요. (' + room.maxPlayers + '명)' });
        }
        player.name = sanitizeName(m.name);
        joinRoom(player, room, false);
        break;
      }

      case 'start': {
        const room = player.room;
        if (!room || !player.isHost) return;
        if (room.phase === 'lobby' || room.phase === 'finished') startGame(room);
        break;
      }

      case 'state': {
        const room = player.room;
        if (!room || !player.alive) break;
        if (room.phase !== 'playing' && room.phase !== 'lobby') break; // 쉬는 시간엔 이동 불가
        if (player.frozenUntil > now) break; // 얼어 있으면 이동 불가
        const x = clampNum(m.x, -MAP_RADIUS, MAP_RADIUS);
        const z = clampNum(m.z, -MAP_RADIUS, MAP_RADIUS);
        const y = clampNum(m.y, 0, 6);
        if (x === null || z === null || y === null) break;
        // 순간이동 방지: 틱당 이동 거리 제한 (달리기+점프 감안 넉넉히)
        const dx = x - player.x, dz = z - player.z;
        if (dx * dx + dz * dz > 9) break;
        player.x = x; player.z = z; player.y = y;
        player.yaw = clampNum(m.yaw, -Math.PI * 2, Math.PI * 2) ?? player.yaw;
        player.pitch = clampNum(m.pitch, -1.5, 1.5) ?? player.pitch;
        player.flags = (m.flags | 0) & 7;
        break;
      }

      case 'throw': {
        const room = player.room;
        if (!room || room.phase !== 'playing' || !player.alive) break;
        if (player.frozenUntil > now) break;
        const kind = m.kind === 'freeze' ? 'freeze' : 'snow';
        if (kind === 'freeze') {
          if (now - player.lastFreezeAt < FREEZE_COOLDOWN_MS) break;
          player.lastFreezeAt = now;
        } else {
          if (now - player.lastThrowAt < 280) break; // 연사 제한
          player.lastThrowAt = now;
        }
        const dir = normDir(m.dx, m.dy, m.dz);
        if (!dir) break;
        const speed = kind === 'freeze' ? 22 : 26;
        const pr = {
          owner: player.id, kind,
          x: player.x + dir.x * 0.5, y: player.y + 1.55, z: player.z + dir.z * 0.5,
          vx: dir.x * speed, vy: dir.y * speed + 2.2, vz: dir.z * speed,
          born: now,
        };
        room.projectiles.push(pr);
        broadcast(room, {
          t: 'throw', id: player.id, kind,
          x: pr.x, y: pr.y, z: pr.z, vx: pr.vx, vy: pr.vy, vz: pr.vz,
        }, player.id);
        break;
      }

      case 'leave':
        leaveRoom(player);
        break;
    }
  });

  ws.on('close', () => leaveRoom(player));
  ws.on('error', () => leaveRoom(player));
});

// 죽은 연결 정리
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);

function sanitizeName(name) {
  const n = String(name || '').trim().slice(0, 12);
  return n || ('눈사람' + Math.floor(100 + Math.random() * 900));
}
function clampMax(v) {
  const n = parseInt(v, 10);
  if ([15, 30, 50, 100].includes(n)) return n;
  return 15;
}
function clampNum(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.min(hi, Math.max(lo, n));
}
function normDir(dx, dy, dz) {
  const x = Number(dx), y = Number(dy), z = Number(dz);
  const len = Math.hypot(x, y, z);
  if (!Number.isFinite(len) || len < 0.001) return null;
  return { x: x / len, y: y / len, z: z / len };
}

server.listen(PORT, () => {
  console.log('온라인 눈싸움 서버 실행 중: http://localhost:' + PORT);
});

// 온라인 눈싸움 — 웹소켓 게임 서버
// 정적 파일(public/) 서빙 + ws 웹소켓 실시간 동기화를 한 프로세스에서 처리한다.
// 모드: 서바이벌(1분30초 x 3라운드, 5초 부활) / 팀 데스매치(RED vs BLUE, 2분30초 x 5라운드, 관전)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const HOST_PASSWORD = process.env.HOST_PASSWORD || '';

// 게임 규칙 (테스트용으로 환경변수로 줄일 수 있다)
const MODES = {
  survival: {
    rounds: parseInt(process.env.GAME_ROUNDS || '3', 10),
    roundSec: parseFloat(process.env.GAME_ROUND_SEC || '90'),   // 1분 30초
    countdownSec: parseFloat(process.env.GAME_COUNTDOWN_SEC || '0'),
  },
  team: {
    rounds: parseInt(process.env.GAME_TEAM_ROUNDS || process.env.GAME_ROUNDS || '5', 10),
    roundSec: parseFloat(process.env.GAME_TEAM_ROUND_SEC || process.env.GAME_ROUND_SEC || '150'), // 2분 30초
    countdownSec: parseFloat(process.env.GAME_COUNTDOWN_SEC || '3'),
  },
};
const BREAK_SEC = parseFloat(process.env.GAME_BREAK_SEC || '5');
const RESPAWN_SEC = 5;
const TICK_HZ = 20;
const MAP_RADIUS = 55;
const MAX_HP = 100;
const SNOW_DMG_BODY = 20;
const SNOW_DMG_HEAD = 100;
const FREEZE_DMG = 6;
const FREEZE_RADIUS = 3.2;
const FREEZE_TIME_MS = 2500;
const FREEZE_ITEM_SEC = parseFloat(process.env.GAME_FREEZE_ITEM_SEC || '30');
const HEAL_ITEM_SEC = parseFloat(process.env.GAME_HEAL_ITEM_SEC || '20');
const HEAL_AMOUNT = 20;
// 쿠키맨 버프 아이템: 생성 주기(초) / 지속 시간(초). 테스트용 환경변수 override 가능
const ITEM_DEFS = {
  freeze:  { spawnSec: FREEZE_ITEM_SEC },
  heal:    { spawnSec: HEAL_ITEM_SEC },
  speed:   { spawnSec: parseFloat(process.env.GAME_SPEED_ITEM_SEC || '25'),
             buffSec: parseFloat(process.env.GAME_SPEED_BUFF_SEC || '5') },   // 이동 속도 2배
  machine: { spawnSec: parseFloat(process.env.GAME_MACHINE_ITEM_SEC || '25'),
             buffSec: parseFloat(process.env.GAME_MACHINE_BUFF_SEC || '3') }, // 공격 딜레이 0.1초
  rainbow: { spawnSec: parseFloat(process.env.GAME_RAINBOW_ITEM_SEC || '40'),
             buffSec: parseFloat(process.env.GAME_RAINBOW_BUFF_SEC || '3') }, // 무적
  jump:    { spawnSec: parseFloat(process.env.GAME_JUMP_ITEM_SEC || '25'),
             buffSec: parseFloat(process.env.GAME_JUMP_BUFF_SEC || '5') },    // 점프 높이 3배
};
const ITEM_KINDS = Object.keys(ITEM_DEFS);
const BUFF_KINDS = ['speed', 'machine', 'rainbow', 'jump'];
const THROW_DELAY_MS = 280;        // 평소 공격 딜레이 (클라이언트 300ms)
const THROW_DELAY_MACHINE_MS = 100; // 머신건 쿠키맨 버프 중 0.1초
const INTEREST_RADIUS = 70;
const INTEREST_MAX = 40;
const EMPTY_ROOM_TTL_MS = 45 * 60 * 1000;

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
  const serve = (p, data) => {
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(p)] || 'application/octet-stream',
      // html/js/css는 업데이트가 바로 반영되게 캐시하지 않는다.
      // (index만 새것이고 game.js가 옛 캐시면 버튼이 죽은 것처럼 보인다)
      'Cache-Control': /\.(html|js|css)$/.test(urlPath) && !urlPath.includes('vendor/')
        ? 'no-cache' : 'public, max-age=86400',
    });
    res.end(data);
  };
  fs.readFile(filePath, (err, data) => {
    if (!err) return serve(filePath, data);
    // 업로드 과정에서 public 폴더가 풀려 파일이 루트에 있는 경우도 서빙한다
    const rootPath = path.join(__dirname, path.normalize(urlPath));
    if (!rootPath.startsWith(__dirname)) { res.writeHead(403); return res.end('forbidden'); }
    fs.readFile(rootPath, (err2, data2) => {
      if (!err2) return serve(rootPath, data2);
      // vendor/ 등 하위 폴더가 풀린 경우 파일명만으로 루트에서 찾는다
      const basePath = path.join(__dirname, path.basename(urlPath));
      fs.readFile(basePath, (err3, data3) => {
        if (err3) { res.writeHead(404); return res.end('not found'); }
        serve(basePath, data3);
      });
    });
  });
});

const wss = new WebSocketServer({ server });

// ---------- 방 / 플레이어 상태 ----------
const rooms = new Map();
let nextPlayerId = 1;
let nextItemId = 1;

function makeCode() {
  for (let i = 0; i < 100; i++) {
    const code = String(Math.floor(1000 + Math.random() * 9000));
    if (!rooms.has(code)) return code;
  }
  return String(Date.now() % 10000).padStart(4, '0');
}

function spawnPoint(room, player) {
  if (room.mode === 'team' && player && player.team) {
    // 팀별 스폰: RED는 서쪽(-x), BLUE는 동쪽(+x)에서 마주 보고 시작
    const side = player.team === 'red' ? -1 : 1;
    for (let i = 0; i < 20; i++) {
      const x = side * (30 + Math.random() * 8);
      const z = (Math.random() - 0.5) * 36;
      let ok = true;
      for (const p of room.players.values()) {
        if (p !== player && p.alive && (p.x - x) ** 2 + (p.z - z) ** 2 < 9) { ok = false; break; }
      }
      if (ok) return { x, z, yaw: side < 0 ? -Math.PI / 2 : Math.PI / 2 };
    }
    return { x: side * 32, z: 0, yaw: side < 0 ? -Math.PI / 2 : Math.PI / 2 };
  }
  for (let i = 0; i < 20; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 12 + Math.random() * (MAP_RADIUS - 20);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    let ok = true;
    for (const p of room.players.values()) {
      if (p !== player && p.alive && (p.x - x) ** 2 + (p.z - z) ** 2 < 9) { ok = false; break; }
    }
    if (ok) return { x, z, yaw: Math.atan2(x, z) };
  }
  return { x: 0, z: 20, yaw: 0 };
}

function newPlayer(ws, name) {
  return {
    id: nextPlayerId++,
    ws, name,
    x: 0, y: 0, z: 0, yaw: 0, pitch: 0,
    flags: 0,
    hp: MAX_HP, alive: true,
    kills: 0, deaths: 0, score: 0,
    team: null, // 'red' | 'blue' | null(서바이벌)
    buffs: { speed: 0, machine: 0, rainbow: 0, jump: 0 }, // 버프 만료 시각(ms)
    freezeAmmo: 1,
    frozenUntil: 0, respawnAt: 0,
    lastThrowAt: 0,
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
    id: p.id, name: p.name, host: p.isHost, team: p.team,
    kills: p.kills, deaths: p.deaths, score: p.score,
    hp: Math.max(0, Math.round(p.hp)), alive: p.alive,
  }));
}
function ranking(room) {
  return roster(room).sort((a, b) =>
    b.kills - a.kills || a.deaths - b.deaths || b.score - a.score);
}

function phaseMsg(room) {
  return {
    t: 'phase', phase: room.phase, round: room.round, rounds: room.cfg.rounds,
    mode: room.mode, teamScore: room.teamScore,
    endsAt: room.phaseEndsAt, serverNow: Date.now(),
  };
}

// ---------- 버프 (쿠키맨 아이템) ----------
function clearBuffs(p) {
  for (const k of BUFF_KINDS) p.buffs[k] = 0;
}
function hasBuff(p, kind, now) {
  return p.buffs[kind] > (now || Date.now());
}
// 남은 버프 시간(ms) 맵. 클라이언트 HUD 표시용
function buffRemaining(p, now) {
  const out = {};
  for (const k of BUFF_KINDS) {
    const remain = p.buffs[k] - now;
    if (remain > 0) out[k] = Math.round(remain);
  }
  return out;
}
// 스냅샷용 버프 비트마스크: 1 스피드, 2 머신건, 4 레인보우(무적), 8 점프
function buffMask(p, now) {
  let mask = 0;
  if (p.buffs.speed > now) mask |= 1;
  if (p.buffs.machine > now) mask |= 2;
  if (p.buffs.rainbow > now) mask |= 4;
  if (p.buffs.jump > now) mask |= 8;
  return mask;
}

function assignTeams(room) {
  if (room.mode !== 'team') {
    for (const p of room.players.values()) p.team = null;
    return;
  }
  // 대기실에서 직접 고른 팀은 유지한다. 팀이 없는 사람(게임 중 합류 등)만
  // 인원 적은 쪽으로 배정한다. 기본 배정은 입장 시 반반으로 이미 돼 있다.
  for (const p of room.players.values()) {
    if (p.team !== 'red' && p.team !== 'blue') {
      p.team = teamMemberCount(room, 'red') <= teamMemberCount(room, 'blue') ? 'red' : 'blue';
    }
  }
}

function teleportPlayer(room, p, reason) {
  const s = spawnPoint(room, p);
  p.x = s.x; p.z = s.z; p.y = 0; p.yaw = s.yaw; p.pitch = 0;
  p.hp = MAX_HP; p.alive = true; p.frozenUntil = 0; p.freezeAmmo = 1; p.flags = 0;
  clearBuffs(p); // 라운드 시작/부활 시 버프 초기화
  send(p.ws, {
    t: 'teleport', x: p.x, z: p.z, yaw: p.yaw, hp: p.hp,
    team: p.team, freezeAmmo: p.freezeAmmo, buffs: {}, reason: reason || 'round',
  });
}

function startRound(room) {
  room.projectiles = [];
  room.items = [];
  const now = Date.now();
  room.nextItemAt = nextItemTimes(now);
  broadcast(room, { t: 'items', list: [] });
  for (const p of room.players.values()) teleportPlayer(room, p, 'round');
  broadcast(room, { t: 'roster', list: roster(room), count: room.players.size, maxPlayers: room.maxPlayers });
  const cd = room.cfg.countdownSec;
  if (cd > 0) {
    room.phase = 'countdown';
    room.phaseEndsAt = now + cd * 1000;
    broadcast(room, phaseMsg(room));
  } else {
    beginPlaying(room);
  }
}

function beginPlaying(room) {
  room.phase = 'playing';
  room.phaseEndsAt = Date.now() + room.cfg.roundSec * 1000;
  // 아이템 타이머는 실제 플레이 시작부터 센다
  room.nextItemAt = nextItemTimes(Date.now());
  broadcast(room, phaseMsg(room));
}

function startGame(room) {
  assignTeams(room);
  for (const p of room.players.values()) { p.kills = 0; p.deaths = 0; p.score = 0; }
  room.teamScore = { red: 0, blue: 0 };
  room.round = 1;
  broadcast(room, { t: 'scoreboard', list: ranking(room), teamScore: room.teamScore, mode: room.mode });
  startRound(room);
}

// 라운드 종료 공통 처리. winner: 'red'|'blue'|'draw'|null(서바이벌)
function endRound(room, winner) {
  if (room.phase !== 'playing') return;
  for (const p of room.players.values()) clearBuffs(p); // 라운드 넘어가면 버프 초기화
  if (room.mode === 'team' && (winner === 'red' || winner === 'blue')) {
    room.teamScore[winner] += 1;
  }
  broadcast(room, {
    t: 'roundEnd', round: room.round, winner: winner || null,
    teamScore: room.teamScore, list: ranking(room), mode: room.mode,
  });
  if (room.round >= room.cfg.rounds) {
    room.phase = 'finished';
    room.phaseEndsAt = 0;
    let finalWinner = null;
    if (room.mode === 'team') {
      finalWinner = room.teamScore.red > room.teamScore.blue ? 'red'
        : room.teamScore.blue > room.teamScore.red ? 'blue' : 'draw';
    }
    broadcast(room, {
      t: 'finished', ranking: ranking(room), mode: room.mode,
      teamScore: room.teamScore, winner: finalWinner,
    });
    broadcast(room, phaseMsg(room));
  } else {
    room.phase = 'break';
    room.phaseEndsAt = Date.now() + BREAK_SEC * 1000;
    broadcast(room, phaseMsg(room));
  }
}

function teamAliveCount(room, team) {
  let n = 0;
  for (const p of room.players.values()) if (p.team === team && p.alive) n++;
  return n;
}
function teamMemberCount(room, team) {
  let n = 0;
  for (const p of room.players.values()) if (p.team === team) n++;
  return n;
}

// 팀 전멸 검사 (양 팀 모두 멤버가 있을 때만)
function checkElimination(room) {
  if (room.mode !== 'team' || room.phase !== 'playing') return;
  if (teamMemberCount(room, 'red') === 0 || teamMemberCount(room, 'blue') === 0) return;
  const redAlive = teamAliveCount(room, 'red');
  const blueAlive = teamAliveCount(room, 'blue');
  if (redAlive === 0 && blueAlive === 0) endRound(room, 'draw');
  else if (redAlive === 0) endRound(room, 'blue');
  else if (blueAlive === 0) endRound(room, 'red');
}

function advancePhase(room) {
  if (room.phase === 'countdown') {
    beginPlaying(room);
  } else if (room.phase === 'playing') {
    // 시간 종료
    if (room.mode === 'team') {
      const r = teamAliveCount(room, 'red');
      const b = teamAliveCount(room, 'blue');
      endRound(room, r > b ? 'red' : b > r ? 'blue' : 'draw');
    } else {
      endRound(room, null);
    }
  } else if (room.phase === 'break') {
    room.round += 1;
    startRound(room);
  }
}

function joinRoom(player, room, isHost) {
  player.room = room;
  player.isHost = isHost;
  room.players.set(player.id, player);
  room.emptySince = 0;
  if (room.mode === 'team') {
    // 늦게 들어온 사람도 인원 적은 팀으로 배정 (대기실 표시용, 시작 시 재배정)
    player.team = teamMemberCount(room, 'red') <= teamMemberCount(room, 'blue') ? 'red' : 'blue';
  } else {
    player.team = null;
  }
  const s = spawnPoint(room, player);
  player.x = s.x; player.z = s.z; player.yaw = s.yaw;
  player.hp = MAX_HP; player.alive = true; player.freezeAmmo = 1;
  clearBuffs(player);
  const pm = phaseMsg(room);
  send(player.ws, {
    t: 'joined', code: room.code, id: player.id, host: isHost,
    maxPlayers: room.maxPlayers, x: player.x, z: player.z, yaw: player.yaw,
    mode: room.mode, team: player.team, teamScore: room.teamScore,
    phase: pm.phase, round: pm.round, rounds: pm.rounds, endsAt: pm.endsAt,
  });
  send(player.ws, { t: 'items', list: room.items });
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
  if (player.isHost && room.players.size > 0) {
    const next = room.players.values().next().value;
    next.isHost = true;
    send(next.ws, { t: 'hostChanged', host: true });
    broadcast(room, { t: 'roster', list: roster(room), count: room.players.size, maxPlayers: room.maxPlayers });
  }
  player.isHost = false;
  checkElimination(room);
}

// ---------- 피격 처리 (서버 권위) ----------
function isFriendly(room, attacker, target) {
  return room.mode === 'team' && attacker && target &&
    attacker.team && attacker.team === target.team;
}

function damage(room, target, attacker, dmg, headshot, hitPos) {
  if (!target.alive || room.phase !== 'playing') return;
  if (isFriendly(room, attacker, target)) return; // 아군 오사 무효
  if (hasBuff(target, 'rainbow')) return; // 레인보우 쿠키맨 무적 중 데미지 무효
  target.hp -= dmg;
  if (attacker && attacker !== target) attacker.score += headshot ? 20 : 10;
  broadcast(room, {
    t: 'hit', target: target.id, attacker: attacker ? attacker.id : 0,
    dmg, hp: Math.max(0, Math.round(target.hp)), headshot: !!headshot,
    x: hitPos ? hitPos.x : target.x, y: hitPos ? hitPos.y : target.y + 1.1,
    z: hitPos ? hitPos.z : target.z,
  });
  if (target.hp <= 0) {
    target.hp = 0;
    target.alive = false;
    clearBuffs(target); // 죽으면 버프 사라짐
    target.deaths += 1;
    if (attacker && attacker !== target) { attacker.kills += 1; attacker.score += 100; }
    const respawnInMs = room.mode === 'team' ? 0 : RESPAWN_SEC * 1000;
    if (room.mode !== 'team') target.respawnAt = Date.now() + respawnInMs;
    broadcast(room, {
      t: 'ko', killer: attacker ? attacker.id : 0, victim: target.id,
      killerName: attacker ? attacker.name : '', victimName: target.name,
      headshot: !!headshot, respawnInMs, mode: room.mode,
      x: target.x, y: target.y + 0.8, z: target.z,
    });
    broadcast(room, { t: 'scoreboard', list: ranking(room), teamScore: room.teamScore, mode: room.mode });
    checkElimination(room);
  }
}

function explodeFreeze(room, pr) {
  const attacker = room.players.get(pr.owner);
  broadcast(room, { t: 'freezeBoom', x: pr.x, y: Math.max(0.3, pr.y), z: pr.z });
  for (const p of room.players.values()) {
    if (p.id === pr.owner || !p.alive) continue;
    if (isFriendly(room, attacker, p)) continue; // 아군은 얼지 않음
    if (hasBuff(p, 'rainbow')) continue; // 무적 중 빙결도 무효
    const dx = p.x - pr.x, dz = p.z - pr.z, dy = (p.y + 0.9) - pr.y;
    if (dx * dx + dz * dz + dy * dy <= FREEZE_RADIUS * FREEZE_RADIUS) {
      p.frozenUntil = Date.now() + FREEZE_TIME_MS;
      damage(room, p, attacker, FREEZE_DMG, false, { x: p.x, y: p.y + 1.0, z: p.z });
      send(p.ws, { t: 'frozen', untilMs: FREEZE_TIME_MS });
    }
  }
}

// ---------- 아이템 (빙결탄 / 쿠키맨 회복·버프) ----------
function nextItemTimes(now) {
  const out = {};
  for (const kind of ITEM_KINDS) out[kind] = now + ITEM_DEFS[kind].spawnSec * 1000;
  return out;
}
function spawnItem(room, kind) {
  // 가운데 크리스마스트리(반경 3)와 너무 겹치지 않는 위치
  let x = 0, z = 0;
  for (let i = 0; i < 20; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 6 + Math.random() * (MAP_RADIUS - 14);
    x = Math.cos(a) * r; z = Math.sin(a) * r;
    if (Math.hypot(x, z) > 5) break;
  }
  const item = { id: nextItemId++, kind, x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 };
  room.items.push(item);
  broadcast(room, { t: 'itemSpawn', item });
  return item;
}

function tickItems(room, now) {
  if (room.phase !== 'playing') return;
  for (const kind of ITEM_KINDS) {
    if (now >= (room.nextItemAt[kind] || 0) && !room.items.some(it => it.kind === kind)) {
      spawnItem(room, kind);
      // 다음 스폰은 이 아이템이 사라진 뒤 간격만큼 뒤 (획득 시점에 다시 잡음)
      room.nextItemAt[kind] = now + ITEM_DEFS[kind].spawnSec * 1000;
    }
  }
  // 획득 판정
  for (let i = room.items.length - 1; i >= 0; i--) {
    const item = room.items[i];
    for (const p of room.players.values()) {
      if (!p.alive) continue;
      const dx = p.x - item.x, dz = p.z - item.z;
      if (dx * dx + dz * dz > 1.4 * 1.4) continue;
      if (item.kind === 'freeze' && p.freezeAmmo > 0) continue; // 이미 있으면 남겨둠
      if (item.kind === 'heal' && p.hp >= MAX_HP) continue;     // 풀피면 남겨둠
      room.items.splice(i, 1);
      if (item.kind === 'freeze') p.freezeAmmo = 1;
      else if (item.kind === 'heal') p.hp = Math.min(MAX_HP, p.hp + HEAL_AMOUNT);
      else p.buffs[item.kind] = now + ITEM_DEFS[item.kind].buffSec * 1000; // 버프 시작/갱신
      room.nextItemAt[item.kind] = now + ITEM_DEFS[item.kind].spawnSec * 1000;
      broadcast(room, { t: 'itemTaken', id: item.id, kind: item.kind, by: p.id });
      if (BUFF_KINDS.includes(item.kind)) {
        // 다른 사람 화면에도 버프 표시(특히 레인보우 반짝임)가 바로 뜨게 알림
        broadcast(room, {
          t: 'buff', id: p.id, kind: item.kind,
          remainMs: Math.round(p.buffs[item.kind] - now),
        });
      }
      send(p.ws, {
        t: 'pickup', kind: item.kind,
        hp: Math.round(p.hp), freezeAmmo: p.freezeAmmo,
        buffs: buffRemaining(p, now),
      });
      break;
    }
  }
}

// ---------- 스윕 히팅 판정 ----------
// 선분 p1-p2 와 선분 q1-q2 사이 최소 거리
function segSegDist(p1, p2, q1, q2) {
  const d1 = [p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]];
  const d2 = [q2[0] - q1[0], q2[1] - q1[1], q2[2] - q1[2]];
  const r = [p1[0] - q1[0], p1[1] - q1[1], p1[2] - q1[2]];
  const a = d1[0] * d1[0] + d1[1] * d1[1] + d1[2] * d1[2];
  const e = d2[0] * d2[0] + d2[1] * d2[1] + d2[2] * d2[2];
  const f = d2[0] * r[0] + d2[1] * r[1] + d2[2] * r[2];
  let s, t;
  if (a <= 1e-9 && e <= 1e-9) { s = 0; t = 0; }
  else if (a <= 1e-9) { s = 0; t = Math.max(0, Math.min(1, f / e)); }
  else {
    const c = d1[0] * r[0] + d1[1] * r[1] + d1[2] * r[2];
    if (e <= 1e-9) { t = 0; s = Math.max(0, Math.min(1, -c / a)); }
    else {
      const b = d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2];
      const denom = a * e - b * b;
      s = denom > 1e-9 ? Math.max(0, Math.min(1, (b * f - c * e) / denom)) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = Math.max(0, Math.min(1, -c / a)); }
      else if (t > 1) { t = 1; s = Math.max(0, Math.min(1, (b - c) / a)); }
    }
  }
  const cx = p1[0] + d1[0] * s - (q1[0] + d2[0] * t);
  const cy = p1[1] + d1[1] * s - (q1[1] + d2[1] * t);
  const cz = p1[2] + d1[2] * s - (q1[2] + d2[2] * t);
  return { dist: Math.hypot(cx, cy, cz), s };
}

// 눈덩이 이동 선분이 플레이어를 맞혔는지: 머리(작은 구) 먼저, 다음 몸통(캡슐)
// 반환: { headshot, s } 또는 null. s는 선분 진행 비율(가장 먼저 맞은 것 선택용)
function sweepHitPlayer(prev, cur, p) {
  const crouch = (p.flags & 2) !== 0;
  const headCenter = [p.x, p.y + (crouch ? 1.18 : 1.58), p.z];
  const headR = 0.34; // 실제 머리(0.26)보다 살짝 넉넉하게
  const head = segSegDist(prev, cur, headCenter, headCenter);
  if (head.dist <= headR) return { headshot: true, s: head.s };
  const bodyBottom = [p.x, p.y + 0.25, p.z];
  const bodyTop = [p.x, p.y + (crouch ? 0.95 : 1.32), p.z];
  const bodyR = 0.58; // 몸통 너비에 맞춘 판정
  const body = segSegDist(prev, cur, bodyBottom, bodyTop);
  if (body.dist <= bodyR) return { headshot: false, s: body.s };
  return null;
}

// ---------- 서버 틱 ----------
function tickRoom(room, now, dt) {
  if ((room.phase === 'playing' || room.phase === 'break' || room.phase === 'countdown') &&
      now >= room.phaseEndsAt) {
    advancePhase(room);
  }
  // 서바이벌 부활
  if (room.mode !== 'team') {
    for (const p of room.players.values()) {
      if (!p.alive && room.phase === 'playing' && now >= p.respawnAt) {
        teleportPlayer(room, p, 'respawn');
        broadcast(room, { t: 'respawn', id: p.id });
      }
    }
  }
  tickItems(room, now);
  // 투사체 (스윕 판정)
  if (room.phase === 'playing' && room.projectiles.length) {
    const alive = [];
    for (const pr of room.projectiles) {
      const prev = [pr.x, pr.y, pr.z];
      pr.vy -= 18 * dt;
      pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.z += pr.vz * dt;
      const cur = [pr.x, pr.y, pr.z];
      let dead = false;
      // 가장 먼저 맞는 상대 찾기 (아군은 통과)
      let best = null;
      for (const p of room.players.values()) {
        if (p.id === pr.owner || !p.alive) continue;
        const attacker = room.players.get(pr.owner);
        if (isFriendly(room, attacker, p)) continue;
        const hit = sweepHitPlayer(prev, cur, p);
        if (hit && (!best || hit.s < best.hit.s)) best = { p, hit };
      }
      if (best) {
        dead = true;
        const attacker = room.players.get(pr.owner);
        const hx = prev[0] + (cur[0] - prev[0]) * best.hit.s;
        const hy = prev[1] + (cur[1] - prev[1]) * best.hit.s;
        const hz = prev[2] + (cur[2] - prev[2]) * best.hit.s;
        if (pr.kind === 'freeze') {
          pr.x = hx; pr.y = hy; pr.z = hz;
          explodeFreeze(room, pr);
        } else {
          damage(room, best.p, attacker,
            best.hit.headshot ? SNOW_DMG_HEAD : SNOW_DMG_BODY,
            best.hit.headshot, { x: hx, y: hy, z: hz });
        }
      } else if (pr.y <= 0 || now - pr.born > 4000) {
        dead = true;
        if (pr.kind === 'freeze') explodeFreeze(room, pr);
        else broadcast(room, { t: 'splash', x: pr.x, y: Math.max(0.1, pr.y), z: pr.z });
      }
      if (!dead) alive.push(pr);
    }
    room.projectiles = alive;
  }
  // 위치 스냅샷 (가까운 플레이어만, 시체 포함)
  if (room.players.size > 1 &&
      (room.phase === 'playing' || room.phase === 'break' || room.phase === 'countdown' || room.phase === 'lobby')) {
    const list = [...room.players.values()];
    for (const me of list) {
      const near = [];
      for (const p of list) {
        if (p.id === me.id) continue;
        const dx = p.x - me.x, dz = p.z - me.z;
        const d2 = dx * dx + dz * dz;
        const teammate = room.mode === 'team' && me.team && p.team === me.team;
        if (teammate || d2 <= INTEREST_RADIUS * INTEREST_RADIUS) near.push([teammate ? -1 : d2, p]);
      }
      near.sort((a, b) => a[0] - b[0]);
      const arr = near.slice(0, INTEREST_MAX).map(([, p]) => [
        p.id,
        Math.round(p.x * 100), Math.round(p.y * 100), Math.round(p.z * 100),
        Math.round(p.yaw * 100), p.flags, p.alive ? 1 : 0,
        p.frozenUntil > now ? 1 : 0,
        Math.max(0, Math.round(p.hp)),
        p.team === 'red' ? 1 : p.team === 'blue' ? 2 : 0,
        Math.round(p.pitch * 100),
        p.alive ? buffMask(p, now) : 0,
      ]);
      if (me.ws.readyState === 1) {
        me.ws.send(JSON.stringify({ t: 'snap', now, players: arr }));
      }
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
        const mode = m.mode === 'team' ? 'team' : 'survival';
        const code = makeCode();
        const room = {
          code, password: pw, mode, cfg: MODES[mode],
          maxPlayers: clampMax(m.maxPlayers),
          players: new Map(), projectiles: [], items: [],
          phase: 'lobby', round: 0, phaseEndsAt: 0, emptySince: 0,
          teamScore: { red: 0, blue: 0 },
          nextItemAt: {},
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

      case 'chooseTeam': {
        const room = player.room;
        const team = m.team === 'red' ? 'red' : m.team === 'blue' ? 'blue' : null;
        if (!room || !team) break;
        if (room.mode !== 'team') {
          send(ws, { t: 'teamError', msg: '팀 데스매치 방에서만 팀을 고를 수 있어요.' });
          break;
        }
        if (room.phase !== 'lobby' && room.phase !== 'finished') {
          send(ws, { t: 'teamError', msg: '게임 중에는 팀을 바꿀 수 없어요. 대기실에서 골라 주세요.' });
          break;
        }
        if (player.team === team) {
          send(ws, { t: 'teamChosen', team });
          break;
        }
        // 인원 차이가 2명을 넘어 벌어지는 선택은 막는다 (서버 판정)
        const redAfter = teamMemberCount(room, 'red') + (team === 'red' ? 1 : -1);
        const blueAfter = teamMemberCount(room, 'blue') + (team === 'blue' ? 1 : -1);
        if (Math.abs(redAfter - blueAfter) > 2) {
          send(ws, {
            t: 'teamError',
            msg: '인원 차이가 너무 벌어져서 그 팀으로 갈 수 없어요. (RED ' +
              teamMemberCount(room, 'red') + '명 : BLUE ' + teamMemberCount(room, 'blue') + '명)',
          });
          break;
        }
        player.team = team;
        send(ws, { t: 'teamChosen', team });
        broadcast(room, { t: 'roster', list: roster(room), count: room.players.size, maxPlayers: room.maxPlayers });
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
        if (room.phase !== 'playing' && room.phase !== 'lobby') break; // 카운트다운/쉬는 시간 이동 불가
        if (player.frozenUntil > now) break;
        const x = clampNum(m.x, -MAP_RADIUS, MAP_RADIUS);
        const z = clampNum(m.z, -MAP_RADIUS, MAP_RADIUS);
        const y = clampNum(m.y, 0, 6);
        if (x === null || z === null || y === null) break;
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
          if (player.freezeAmmo <= 0) break; // 목숨당 1개, 아이템으로 충전
          player.freezeAmmo -= 1;
          send(ws, { t: 'freezeAmmo', count: player.freezeAmmo });
        } else {
          const delay = hasBuff(player, 'machine', now)
            ? THROW_DELAY_MACHINE_MS : THROW_DELAY_MS;
          if (now - player.lastThrowAt < delay) break;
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

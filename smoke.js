// 로컬 스모크 + 부하 테스트: 서버를 띄우고 봇으로 방 생성/입장/시작/라운드 전환/지연을 검증한다.
'use strict';
const { spawn } = require('child_process');
const WebSocket = require('ws');

const PORT = 3210;
const URL = 'ws://localhost:' + PORT;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + name + (extra ? ' — ' + extra : ''));
  if (!cond) failures++;
}

function bot(name) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(URL);
    const b = { ws, name, msgs: [], waiters: [] };
    ws.on('message', (raw) => {
      const m = JSON.parse(raw);
      b.msgs.push(m);
      b.waiters = b.waiters.filter(w => !w(m));
    });
    ws.on('open', () => resolve(b));
    ws.on('error', reject);
    b.send = (o) => ws.send(JSON.stringify(o));
    b.waitFor = (type, timeout = 5000) => new Promise((res, rej) => {
      const found = b.msgs.find(m => m.t === type);
      if (found) return res(found);
      const timer = setTimeout(() => rej(new Error(name + ' timeout waiting ' + type)), timeout);
      b.waiters.push((m) => { if (m.t === type) { clearTimeout(timer); res(m); return true; } return false; });
    });
    b.waitForWhere = (fn, timeout = 8000) => new Promise((res, rej) => {
      const found = b.msgs.find(fn);
      if (found) return res(found);
      const timer = setTimeout(() => rej(new Error(name + ' timeout waiting condition')), timeout);
      b.waiters.push((m) => { if (fn(m)) { clearTimeout(timer); res(m); return true; } return false; });
    });
  });
}

async function main() {
  const server = spawn('node', ['server.js'], {
    cwd: __dirname + '/..',
    env: { ...process.env, PORT: String(PORT), GAME_ROUND_SEC: '4', GAME_BREAK_SEC: '2', GAME_ROUNDS: '3' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', d => process.stdout.write('[server] ' + d));
  server.stderr.on('data', d => process.stderr.write('[server-err] ' + d));
  await sleep(700);

  try {
    // 1) 방 생성 + 입장
    const host = await bot('host');
    host.send({ t: 'create', name: '선생님', password: 'test1234', maxPlayers: 100 });
    const joined = await host.waitFor('joined');
    check('방 생성 + 4자리 코드', /^\d{4}$/.test(joined.code), 'code=' + joined.code);
    check('방장 표시', joined.host === true);
    const code = joined.code;

    const guest = await bot('guest');
    guest.send({ t: 'join', name: '학생1', code });
    const gj = await guest.waitFor('joined');
    check('방 코드 입장', gj.code === code && gj.host === false);

    const bad = await bot('bad');
    bad.send({ t: 'join', name: '학생X', code: '0000' === code ? '0001' : '0000' });
    const err = await bad.waitFor('error');
    check('틀린 코드 거부', !!err.msg, err.msg);
    bad.ws.close();

    // 2) 지연 측정 (ping/pong 왕복)
    const rtts = [];
    for (let i = 0; i < 20; i++) {
      const t0 = Date.now();
      host.send({ t: 'ping', c: t0 });
      await host.waitForWhere(m => m.t === 'pong' && m.c === t0);
      rtts.push(Date.now() - t0);
      await sleep(30);
    }
    rtts.sort((a, b) => a - b);
    check('ping 왕복 지연 (로컬)', rtts[10] < 50, '중앙값 ' + rtts[10] + 'ms, 최대 ' + rtts[19] + 'ms');

    // 3) 방장만 시작 가능 + 라운드 흐름
    guest.send({ t: 'start' });
    await sleep(300);
    check('학생은 시작 불가', !guest.msgs.some(m => m.t === 'phase' && m.phase === 'playing'));
    host.send({ t: 'start' });
    const ph1 = await host.waitForWhere(m => m.t === 'phase' && m.phase === 'playing' && m.round === 1);
    check('방장 시작 -> 라운드 1', !!ph1);

    // 4) 위치 동기화: guest가 움직이면 host가 스냅샷으로 받는다
    guest.msgs.length = 0; host.msgs.length = 0;
    let gx = gj.x, gz = gj.z;
    const moveTimer = setInterval(() => {
      gx += 0.2; // 틱당 제한(3m) 안쪽
      guest.send({ t: 'state', x: gx, y: 0, z: gz, yaw: 0, pitch: 0, flags: 0 });
    }, 50);
    await sleep(600);
    clearInterval(moveTimer);
    const snaps = host.msgs.filter(m => m.t === 'snap');
    check('위치 스냅샷 수신 (20Hz 근접)', snaps.length >= 8, snaps.length + '개/0.6초');
    const lastSnap = snaps[snaps.length - 1];
    const guestInSnap = lastSnap && lastSnap.players.find(p => p[0] === gj.id);
    check('스냅샷에 상대 위치 포함', !!guestInSnap,
      guestInSnap ? 'x=' + (guestInSnap[1] / 100).toFixed(1) + ' (목표 ' + gx.toFixed(1) + ')' : '');

    // 5) 투척 -> 상대에게 throw 이벤트 전달
    host.msgs.length = 0;
    guest.send({ t: 'throw', kind: 'snow', dx: 0, dy: 0.1, dz: -1 });
    const thr = await host.waitFor('throw', 3000).catch(() => null);
    check('투척 이벤트 전달', !!thr);

    // 6) 쉬는 시간 전환 (라운드 4초) -> break -> 라운드 2
    const brk = await host.waitForWhere(m => m.t === 'phase' && m.phase === 'break', 6000).catch(() => null);
    check('라운드 종료 -> 쉬는 시간', !!brk);
    if (brk) {
      const remain = brk.endsAt - brk.serverNow;
      check('쉬는 시간 길이 설정값(2초 테스트)', Math.abs(remain - 2000) < 300, remain + 'ms');
      const ph2 = await host.waitForWhere(m => m.t === 'phase' && m.phase === 'playing' && m.round === 2, 5000).catch(() => null);
      check('쉬는 시간 뒤 라운드 2 시작', !!ph2);
    }

    // 7) 부하: 100명 입장 + 20Hz 상태 전송 3초
    const bots = [];
    for (let i = 0; i < 98; i++) {
      const b = await bot('bot' + i);
      b.send({ t: 'join', name: '봇' + i, code });
      bots.push(b);
    }
    await sleep(800);
    const rosterMsg = [...host.msgs].reverse().find(m => m.t === 'roster');
    check('100명 동시 입장', rosterMsg && rosterMsg.count === 100,
      rosterMsg ? rosterMsg.count + '명' : '명단 없음');

    let snapCount = 0, snapBytes = 0;
    host.ws.on('message', (raw) => {
      const m = JSON.parse(raw);
      if (m.t === 'snap') { snapCount++; snapBytes += raw.length; }
    });
    const stateTimers = bots.map((b, i) => setInterval(() => {
      b.send({ t: 'state', x: Math.sin(i) * 20, y: 0, z: Math.cos(i) * 20, yaw: i, pitch: 0, flags: 0 });
    }, 50));
    const t0 = Date.now();
    host.send({ t: 'ping', c: t0 });
    await host.waitForWhere(m => m.t === 'pong' && m.c === t0, 5000).catch(() => null);
    const loadRtt = Date.now() - t0;
    await sleep(3000);
    stateTimers.forEach(clearInterval);
    check('100명 부하 중 스냅샷 유지', snapCount >= 40, snapCount + '개/3초, 평균 ' + Math.round(snapBytes / Math.max(1, snapCount)) + '바이트');
    check('100명 부하 중 ping 왕복', loadRtt < 500, loadRtt + 'ms');

    bots.forEach(b => b.ws.close());
    host.ws.close(); guest.ws.close();
  } finally {
    server.kill();
  }
  console.log(failures === 0 ? '\n모든 테스트 통과' : '\n실패 ' + failures + '건');
  process.exit(failures ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });

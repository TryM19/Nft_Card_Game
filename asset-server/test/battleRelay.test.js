/**
 * 小人走动中转测试（前端美化第 3 步，10-30）：起一个空的 HTTP 服务器挂上中转，用 ws 当两个玩家的浏览器连进去。
 * 运行：npm test
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';

import WebSocket from 'ws';

import { attachBattleRelay, cleanPosition, RELAY_PATH } from '../src/battleRelay.js';

const ORIGIN = 'http://localhost:5182';
const BATTLE = '0xe7f1725e7734ce288f8367e1bb143e90bb3f0512';
const ALICE = '0x70997970c51812dc3a010c7d01b50e0d17dc79c8';
const BOB = '0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc';

let server;
let relay;
let base;

/** 用 player 的身份连进 room，带上 origin；返回连接（已经打开）和一个收消息的队列 */
const join = (room, player, origin = ORIGIN) => new Promise((resolve, reject) => {
  const socket = new WebSocket(`${base}${RELAY_PATH}?room=${room}&player=${player}`, { origin });
  const inbox = [];
  const waiters = [];

  socket.on('message', (data) => {
    const message = JSON.parse(data.toString());
    const waiter = waiters.shift();

    if (waiter) waiter(message);
    else inbox.push(message);
  });

  /** 等下一条消息（等 ms 毫秒还没有就返回 null） */
  socket.next = (ms = 500) => (inbox.length ? Promise.resolve(inbox.shift()) : new Promise((done) => {
    const timer = setTimeout(() => {
      waiters.splice(waiters.indexOf(waiter), 1);
      done(null);
    }, ms);

    const waiter = (message) => {
      clearTimeout(timer);
      done(message);
    };

    waiters.push(waiter);
  }));

  socket.once('open', () => resolve(socket));
  socket.once('error', reject);
});

/** 关掉连接并等它关好 */
const leave = (socket) => new Promise((resolve) => {
  socket.once('close', resolve);
  socket.close();
});

// 测试前：起一个空的 HTTP 服务器（随机端口），挂上中转
before(async () => {
  server = http.createServer();
  relay = attachBattleRelay(server, { corsOrigins: [ORIGIN] });
  await new Promise((resolve) => server.listen(0, resolve));
  base = `ws://127.0.0.1:${server.address().port}`;
});

// 测试后：关掉中转和服务器
after(async () => {
  await relay.close();
  await new Promise((resolve) => server.close(resolve));
});

describe('cleanPosition 检查位置消息', () => {
  it('合格的消息留下 t / x / z / f / m，多余字段丢掉', () => {
    assert.deepEqual(
      cleanPosition({ t: 'pos', x: 1.5, z: -2, f: 3.1, m: true, evil: 'x' }),
      { t: 'pos', x: 1.5, z: -2, f: 3.1, m: 1 },
    );
  });

  it('不是数字、超出范围、类型不对的都拒绝', () => {
    assert.equal(cleanPosition({ t: 'pos', x: '1', z: 0, f: 0 }), null);
    assert.equal(cleanPosition({ t: 'pos', x: 999, z: 0, f: 0 }), null);
    assert.equal(cleanPosition({ t: 'pos', x: Number.NaN, z: 0, f: 0 }), null);
    assert.equal(cleanPosition({ t: 'card', x: 0, z: 0, f: 0 }), null);
    assert.equal(cleanPosition(null), null);
  });
});

describe('中转', () => {
  it('一个人发的位置转给同房间的另一个人，带上是谁发的', async () => {
    const room = `${BATTLE}:1`;
    const alice = await join(room, ALICE);
    const bob = await join(room, BOB);
    alice.send(JSON.stringify({ t: 'pos', x: 1, z: 2, f: 0.5, m: 1 }));
    assert.deepEqual(await bob.next(), { t: 'pos', x: 1, z: 2, f: 0.5, m: 1, p: ALICE });
    assert.equal(await alice.next(200), null, '自己发的不会转回给自己');
    await leave(alice);
    assert.deepEqual(await bob.next(), { t: 'leave', p: ALICE });
    await leave(bob);
  });

  it('后连上的人马上收到房间里别人最后的位置', async () => {
    const room = `${BATTLE}:2`;
    const alice = await join(room, ALICE);
    alice.send(JSON.stringify({ t: 'pos', x: -3, z: 1.8, f: 1, m: 0 }));
    alice.send(JSON.stringify({ t: 'pos', x: -2, z: 1.9, f: 1.2, m: 0 }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    const bob = await join(room, BOB);
    assert.deepEqual(await bob.next(), { t: 'pos', x: -2, z: 1.9, f: 1.2, m: 0, p: ALICE });
    await leave(alice);
    await leave(bob);
  });

  it('不同对局的房间互不相通，不合格的消息不转发', async () => {
    const alice = await join(`${BATTLE}:3`, ALICE);
    const bob = await join(`${BATTLE}:4`, BOB);
    const carol = await join(`${BATTLE}:3`, BOB);
    alice.send(JSON.stringify({ t: 'pos', x: 0, z: 0, f: 0, m: 0 }));
    alice.send('不是 JSON');
    alice.send(JSON.stringify({ t: 'pos', x: 100, z: 0, f: 0 }));
    assert.deepEqual(await carol.next(), { t: 'pos', x: 0, z: 0, f: 0, m: 0, p: ALICE });
    assert.equal(await carol.next(200), null, '坏消息不转发');
    assert.equal(await bob.next(200), null, '别的房间收不到');
    await Promise.all([leave(alice), leave(bob), leave(carol)]);
  });

  it('不允许的网页、房间号或地址不对的连接被拒绝', async () => {
    await assert.rejects(join(`${BATTLE}:5`, ALICE, 'http://evil.example'));
    const bad = new WebSocket(`${base}${RELAY_PATH}?room=nope&player=${ALICE}`, { origin: ORIGIN });
    const code = await new Promise((resolve) => bad.on('close', resolve));
    assert.equal(code, 1008);
  });
});

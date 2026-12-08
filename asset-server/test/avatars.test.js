/**
 * 小人选择接口测试（前端美化 2.2，11-03）：用本次测试临时生成的账户签名，不需要链。
 * 运行：npm test
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

import { createApp } from '../src/app.js';
import { avatarMessage } from '../src/avatars.js';
import { createRepo, openDb } from '../src/db.js';
import { createLocalStorage } from '../src/storage.js';

// 两个临时账户只在本次进程中签名。
const PLAYER = privateKeyToAccount(generatePrivateKey());
const OTHER = privateKeyToAccount(generatePrivateKey());
const MINUTE = 60 * 1000;

/** 在临时目录里起一个资源服务（随机端口），返回请求函数 api 和关闭函数 */
const startServer = async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asset-server-avatars-'));

  const config = {
    publicBaseUrl: 'http://assets.test',
    corsOrigins: ['http://localhost:5173'],
    adminToken: 'test-token',
  };

  const app = createApp({
    config,
    repo: createRepo(openDb(path.join(dir, 'data'))),
    storage: createLocalStorage(path.join(dir, 'uploads')),
  });

  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;

  // 发请求：json 不为 undefined 时作为 JSON 请求体
  const api = async (method, url, { json } = {}) => {
    const body = json === undefined ? undefined : JSON.stringify(json);
    const res = await fetch(base + url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };

  return { api, close: () => server.close() };
};

/** signer 签一份保存请求：签名的文字里是 signer 自己的地址（校验和格式）；avatar、signedAt 可以改 */
const signedBody = async (signer, { avatar = 'bubble', signedAt = Date.now() } = {}) => ({
  address: signer.address,
  avatar,
  signedAt,
  signature: await signer.signMessage({ message: avatarMessage({ address: signer.address, avatar, signedAt }) }),
});

describe('小人选择接口', () => {
  let srv;
  before(async () => { srv = await startServer(); });
  after(() => srv.close());

  it('没存过：avatar 是 null，地址换成校验和格式', async () => {
    const res = await srv.api('GET', `/api/avatars/${PLAYER.address.toLowerCase()}`);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { address: PLAYER.address, avatar: null });
  });

  it('签名对：保存成功，之后读得到', async () => {
    const body = await signedBody(PLAYER, { avatar: 'bubble', signedAt: Date.now() - 2 * MINUTE });
    const res = await srv.api('POST', '/api/avatars', { json: body });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { address: PLAYER.address, avatar: 'bubble', signedAt: body.signedAt });
    assert.equal((await srv.api('GET', `/api/avatars/${PLAYER.address}`)).body.avatar, 'bubble');
  });

  it('请求里的地址是全小写也能存（钱包给的是全小写）', async () => {
    const body = await signedBody(PLAYER, { avatar: 'pebble', signedAt: Date.now() - MINUTE });
    const res = await srv.api('POST', '/api/avatars', { json: { ...body, address: PLAYER.address.toLowerCase() } });
    assert.equal(res.status, 200);
    assert.equal((await srv.api('GET', `/api/avatars/${PLAYER.address}`)).body.avatar, 'pebble');
  });

  it('别人签的存不进来、签完改了小人也存不进来：403', async () => {
    // OTHER 签的，却说是 PLAYER 的
    const forged = await signedBody(OTHER, { avatar: 'starfox' });
    assert.equal((await srv.api('POST', '/api/avatars', { json: { ...forged, address: PLAYER.address } })).status, 403);
    // PLAYER 签的是 ember，请求里换成 starfox
    const changed = await signedBody(PLAYER, { avatar: 'ember' });
    assert.equal((await srv.api('POST', '/api/avatars', { json: { ...changed, avatar: 'starfox' } })).status, 403);
    assert.equal((await srv.api('GET', `/api/avatars/${PLAYER.address}`)).body.avatar, 'pebble');
  });

  it('拿以前的签名再存：409；新的签名照样能存', async () => {
    // 比已存的（1 分钟前）还早的签名
    const older = await signedBody(PLAYER, { avatar: 'ember', signedAt: Date.now() - 3 * MINUTE });
    assert.equal((await srv.api('POST', '/api/avatars', { json: older })).status, 409);
    // 同一份签名发两次：第二次 409
    const fresh = await signedBody(PLAYER, { avatar: 'starfox' });
    assert.equal((await srv.api('POST', '/api/avatars', { json: fresh })).status, 200);
    assert.equal((await srv.api('POST', '/api/avatars', { json: fresh })).status, 409);
    assert.equal((await srv.api('GET', `/api/avatars/${PLAYER.address}`)).body.avatar, 'starfox');
  });

  it('签名太旧、时间在将来：400', async () => {
    const stale = await signedBody(OTHER, { signedAt: Date.now() - 11 * MINUTE });
    assert.equal((await srv.api('POST', '/api/avatars', { json: stale })).status, 400);
    const ahead = await signedBody(OTHER, { signedAt: Date.now() + 6 * MINUTE });
    assert.equal((await srv.api('POST', '/api/avatars', { json: ahead })).status, 400);
    assert.equal((await srv.api('GET', `/api/avatars/${OTHER.address}`)).body.avatar, null);
  });

  it('格式不对：400', async () => {
    const good = await signedBody(OTHER);

    const cases = [
      { ...good, address: '0x1234' },
      { ...good, avatar: 'Bubble!' },
      { ...good, signedAt: String(good.signedAt) },
      { ...good, signature: 'not-hex' },
      { address: good.address },
    ];

    for (const json of cases) {
      const res = await srv.api('POST', '/api/avatars', { json });
      assert.equal(res.status, 400, JSON.stringify(json));
      assert.ok(res.body.error);
    }

    assert.equal((await srv.api('GET', '/api/avatars/not-an-address')).status, 400);
  });
});

/**
 * 接口测试（训练场第 1 步，11-06）：健康检查、链上情况、404、跨域。用假链，不需要真节点。
 * 运行：npm test
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { createApp } from '../src/app.js';
import { createChainReader } from '../src/chain/reader.js';
import { CARDS, createFakeChain } from './fakeChain.js';

const ORIGIN = 'http://localhost:5173';

/** 起一个训练服务（随机端口），返回 { base, fake, close } */
const startServer = async () => {
  const fake = createFakeChain();
  const reader = createChainReader({ cardsAddress: CARDS, cacheMs: 0, client: fake });
  const app = createApp({ config: { corsOrigins: [ORIGIN] }, reader });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  return {
    base: `http://127.0.0.1:${server.address().port}`,
    fake,
    close: () => new Promise((resolve) => { server.close(resolve); }),
  };
};

describe('接口：健康检查和链上情况', () => {
  let ctx;

  before(async () => {
    ctx = await startServer();
  });

  after(() => ctx.close());

  it('GET /api/health 返回 ok', async () => {
    const res = await fetch(`${ctx.base}/api/health`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
  });

  it('GET /api/training/status 返回规则合约版本、配置版本、卡种数', async () => {
    const body = await (await fetch(`${ctx.base}/api/training/status`)).json();
    assert.equal(body.ok, true);
    assert.equal(body.rulesVersion, 3);
    assert.equal(body.configVersion, 8);
    assert.equal(body.timeoutLimit, 3);
    assert.equal(body.cardTypes, 3);
    assert.equal(body.playableCardTypes, 2);
  });

  it('链上的规则合约版本不认识时，status 返回 ok: false 和原因', async () => {
    ctx.fake.data.rulesVersion = 4;
    const body = await (await fetch(`${ctx.base}/api/training/status`)).json();
    ctx.fake.data.rulesVersion = 3;
    assert.equal(body.ok, false);
    assert.match(body.error, /v4/);
  });

  it('不存在的接口返回 404 和中文说明', async () => {
    const res = await fetch(`${ctx.base}/api/nope`);
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: '接口不存在' });
  });

  it('允许的前端能跨域', async () => {
    const res = await fetch(`${ctx.base}/api/health`, { headers: { Origin: ORIGIN } });
    assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN);
  });
});

/**
 * 水龙头接口测试（对战改造第 4 步）：用假的链（内存里记余额），不需要真节点。
 * 连本机模拟链的检查见 docs/ 里第 4 步的变更记录。
 * 运行：npm test
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { getAddress, parseEther } from 'viem';

import { createApp } from '../src/app.js';
import { createRepo, openDb } from '../src/db.js';
import { createFaucet } from '../src/faucet.js';
import { createLocalStorage } from '../src/storage.js';

const FAUCET = getAddress('0x00000000000000000000000000000000000000fa');
const PLAYER = '0x70997970c51812dc3a010c7d01b50e0d17dc79c8'; // 钱包给的是全小写
const PLAYER_CHECKSUM = getAddress(PLAYER);

/**
 * 假的链：余额存在内存里（键是校验和格式的地址），transfer 等 20 毫秒再记账（模拟等确认，测排队）。
 * down 为 true 时模拟连不上链
 */
const createFakeChain = (faucetBalance = parseEther('10')) => {
  const balances = new Map([[FAUCET, faucetBalance]]);

  const fake = {
    address: FAUCET,
    down: false,
    transfers: [],
    // 查余额：没记过的地址是 0
    async getBalance(address) {
      if (fake.down) throw new Error('连不上（测试）');
      return balances.get(address) ?? 0n;
    },
    // 转账：等一会儿再记账，返回假的交易哈希
    async transfer(to, value) {
      await new Promise((resolve) => { setTimeout(resolve, 20); });
      balances.set(FAUCET, balances.get(FAUCET) - value);
      balances.set(to, (balances.get(to) ?? 0n) + value);
      fake.transfers.push({ to, value });
      return `0x${String(fake.transfers.length).padStart(64, '0')}`;
    },
    // 测试里直接改余额
    setBalance(address, value) {
      balances.set(address, value);
    },
  };

  return fake;
};

/** 在临时目录里起一个资源服务（随机端口），faucet 不传就是关闭的水龙头；返回请求函数 api 和关闭函数 */
const startServer = async (faucet) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asset-server-faucet-'));

  const config = {
    publicBaseUrl: 'http://assets.test',
    corsOrigins: ['http://localhost:5173'],
    adminToken: 'test-token',
  };

  const app = createApp({
    config,
    repo: createRepo(openDb(path.join(dir, 'data'))),
    storage: createLocalStorage(path.join(dir, 'uploads')),
    faucet,
  });

  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;

  // 发请求：json 不为 undefined 时作为 JSON 请求体；raw 是原样发送的请求体（测非法 JSON）
  const api = async (method, url, { json, raw } = {}) => {
    const body = raw ?? (json === undefined ? undefined : JSON.stringify(json));
    const res = await fetch(base + url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };

  return { api, close: () => server.close() };
};

describe('水龙头没有配置', () => {
  let srv;
  before(async () => { srv = await startServer(); });
  after(() => srv.close());

  it('GET 返回 enabled: false，POST 返回 503', async () => {
    assert.deepEqual((await srv.api('GET', '/api/faucet')).body, { enabled: false });
    const res = await srv.api('POST', '/api/faucet', { json: { address: PLAYER } });
    assert.equal(res.status, 503);
    assert.match(res.body.error, /FAUCET_PRIVATE_KEY/);
  });
});

describe('水龙头', () => {
  let srv;
  let chain;

  before(async () => {
    chain = createFakeChain();
    srv = await startServer(createFaucet({ chain, amount: '0.1', minBalance: '0.02' }));
  });

  after(() => srv.close());

  it('GET 返回水龙头地址、余额、每次领多少、余额低于多少才能领', async () => {
    assert.deepEqual((await srv.api('GET', '/api/faucet')).body, {
      enabled: true, address: FAUCET, balance: '10', amount: '0.1', minBalance: '0.02',
    });
  });

  it('地址不对返回 400，不转账', async () => {
    for (const json of [{}, { address: '' }, { address: '0x1234' }, { address: 42 }]) {
      const res = await srv.api('POST', '/api/faucet', { json });
      assert.equal(res.status, 400, JSON.stringify(json));
      assert.equal(res.body.error, '地址格式不对');
    }

    assert.equal((await srv.api('POST', '/api/faucet', { raw: '{不是 JSON' })).status, 400);
    assert.equal(chain.transfers.length, 0);
  });

  it('余额不低于 0.02 时返回 409，不转账', async () => {
    chain.setBalance(PLAYER_CHECKSUM, parseEther('0.02'));
    const res = await srv.api('POST', '/api/faucet', { json: { address: PLAYER } });
    assert.equal(res.status, 409);
    assert.match(res.body.error, /余额还有 0\.02 个 02/);
    assert.equal(chain.transfers.length, 0);
  });

  it('余额低于 0.02 时转 0.1 个，返回交易哈希；地址统一成校验和格式', async () => {
    chain.setBalance(PLAYER_CHECKSUM, parseEther('0.0199'));
    const res = await srv.api('POST', '/api/faucet', { json: { address: PLAYER } });
    assert.equal(res.status, 200);
    assert.equal(res.body.address, PLAYER_CHECKSUM);
    assert.equal(res.body.amount, '0.1');
    assert.match(res.body.txHash, /^0x[0-9a-f]{64}$/);
    assert.deepEqual(chain.transfers, [{ to: PLAYER_CHECKSUM, value: parseEther('0.1') }]);
    assert.equal((await srv.api('GET', '/api/faucet')).body.balance, '9.9');
  });

  it('同一个地址同时点两次只转一次（排队处理，第二次看到的是到账后的余额）', async () => {
    const other = getAddress('0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc');
    const before = chain.transfers.length;

    const results = await Promise.all([
      srv.api('POST', '/api/faucet', { json: { address: other } }),
      srv.api('POST', '/api/faucet', { json: { address: other } }),
    ]);

    assert.deepEqual(results.map((res) => res.status).sort(), [200, 409]);
    assert.equal(chain.transfers.length, before + 1);
  });

  it('水龙头的钱不够（要留手续费）时返回 503', async () => {
    const poor = createFakeChain(parseEther('0.1'));
    const poorSrv = await startServer(createFaucet({ chain: poor }));

    try {
      const res = await poorSrv.api('POST', '/api/faucet', { json: { address: PLAYER } });
      assert.equal(res.status, 503);
      assert.match(res.body.error, /水龙头的 02 不够了/);
      assert.equal(poor.transfers.length, 0);
    } finally {
      poorSrv.close();
    }
  });

  it('连不上链时 POST 返回 503，GET 的余额是 null', async () => {
    chain.down = true;

    try {
      const res = await srv.api('POST', '/api/faucet', { json: { address: PLAYER } });
      assert.equal(res.status, 503);
      assert.match(res.body.error, /连不上链/);
      assert.equal((await srv.api('GET', '/api/faucet')).body.balance, null);
    } finally {
      chain.down = false;
    }
  });
});

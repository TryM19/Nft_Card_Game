/**
 * 接口测试：每个用例都在临时目录里起一个全新的服务（随机端口）。
 * 运行：npm test
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { createApp } from '../src/app.js';
import { createRepo, openDb } from '../src/db.js';
import { createLocalStorage } from '../src/storage.js';

const TOKEN = 'test-token';

// 1×1 像素的 PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

const PNG2 = Buffer.concat([PNG, Buffer.from([0])]); // 内容不同 → 文件名不同
// 替换卡面测试用的图：内容各不一样，不和前面测试留下的战场共用文件（共用的文件有人引用，不会被删）
const FACE_A = Buffer.concat([PNG, Buffer.from([0x10])]);
const FACE_B = Buffer.concat([PNG, Buffer.from([0x11])]);
const FACE_C = Buffer.concat([PNG, Buffer.from([0x12])]);

/** 在临时目录里起一个全新的资源服务（随机端口），返回地址、请求函数 api、存储和关闭函数 */
const startServer = async ({ adminToken = TOKEN } = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asset-server-test-'));
  const config = { publicBaseUrl: 'http://assets.test', corsOrigins: ['http://localhost:5173'], adminToken };
  const storage = createLocalStorage(path.join(dir, 'uploads'));
  const app = createApp({ config, repo: createRepo(openDb(path.join(dir, 'data'))), storage });
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;

  // 发请求到这个测试服务，默认带管理员令牌；返回状态码、响应头和解析好的 JSON
  const api = async (method, url, { form, token = adminToken } = {}) => {
    const res = await fetch(base + url, {
      method,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body: form,
    });

    const text = await res.text();
    return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
  };

  return { base, api, storage, close: () => server.close() };
};

/** 拼一个 multipart 表单：普通字段 + 可选的文件（字段名 file） */
const formOf = (fields, file, type = 'image/png') => {
  const form = new FormData();
  Object.entries(fields).forEach(([key, value]) => form.append(key, value));
  if (file) form.append('file', new Blob([file], { type }), 'upload');
  return form;
};

describe('资源服务接口', () => {
  let srv;
  before(async () => { srv = await startServer(); });
  after(() => srv.close());

  it('健康检查和空清单', async () => {
    assert.deepEqual((await srv.api('GET', '/api/health')).body, { ok: true });

    assert.deepEqual(
      (await srv.api('GET', '/api/manifest')).body,
      { cards: [], battlegrounds: [], ui: {}, cardFaces: {} },
    );
  });

  it('管理接口要令牌', async () => {
    assert.equal((await srv.api('GET', '/api/admin/me', { token: '' })).status, 401);
    assert.equal((await srv.api('GET', '/api/admin/me', { token: 'wrong' })).status, 401);
    assert.equal((await srv.api('GET', '/api/admin/me')).status, 200);
  });

  it('卡牌：增、查、改、删，并同步清理文件', async () => {
    const created = await srv.api('POST', '/api/admin/cards', { form: formOf({ name: '测试卡' }, PNG) });
    assert.equal(created.status, 201);
    assert.equal(created.body.name, '测试卡');
    assert.equal(created.body.enabled, true);

    // 游戏停用旧卡牌：公共清单里固定没有卡牌；文件能访问，并带安全响应头
    let manifest = (await srv.api('GET', '/api/manifest')).body;
    assert.deepEqual(manifest.cards, []);
    const fileRes = await fetch(`${srv.base}/files/${created.body.file}`);
    assert.equal(fileRes.status, 200);
    assert.match(fileRes.headers.get('content-security-policy'), /default-src 'none'/);

    // 改名 + 停用：清单里不再出现，管理列表里还在
    const patched = await srv.api(
      'PATCH',
      `/api/admin/cards/${created.body.id}`,
      { form: formOf({ name: '改名卡', enabled: 'false' }) },
    );

    assert.equal(patched.body.name, '改名卡');
    assert.equal(patched.body.enabled, false);
    manifest = (await srv.api('GET', '/api/manifest')).body;
    assert.equal(manifest.cards.length, 0);
    assert.equal((await srv.api('GET', '/api/admin/cards')).body.length, 1);

    // 换图：旧文件没人引用了，被删掉
    const oldFile = path.join(srv.storage.dir, created.body.file);
    const replaced = await srv.api('PATCH', `/api/admin/cards/${created.body.id}`, { form: formOf({}, PNG2) });
    assert.notEqual(replaced.body.file, created.body.file);
    assert.equal(fs.existsSync(oldFile), false);

    // 删除：记录和文件都没了
    assert.equal((await srv.api('DELETE', `/api/admin/cards/${created.body.id}`)).status, 204);
    assert.equal((await srv.api('GET', '/api/admin/cards')).body.length, 0);
    assert.equal(fs.existsSync(path.join(srv.storage.dir, replaced.body.file)), false);
    assert.equal((await srv.api('DELETE', `/api/admin/cards/${created.body.id}`)).status, 404);
  });

  it('卡牌：缺名称、缺图片、格式不对都返回 400', async () => {
    assert.equal((await srv.api('POST', '/api/admin/cards', { form: formOf({}, PNG) })).status, 400);
    assert.equal((await srv.api('POST', '/api/admin/cards', { form: formOf({ name: 'x' }) })).status, 400);

    const wrongType = await srv.api(
      'POST',
      '/api/admin/cards',
      { form: formOf({ name: 'x' }, Buffer.from('hi'), 'text/plain') },
    );

    assert.equal(wrongType.status, 400);
    assert.match(wrongType.body.error, /只支持/);
  });

  it('战场：自动生成 key、重名加后缀、key 格式校验', async () => {
    const a = await srv.api('POST', '/api/admin/battlegrounds', { form: formOf({ name: 'My Ground' }, PNG) });
    const b = await srv.api('POST', '/api/admin/battlegrounds', { form: formOf({ name: 'My Ground' }, PNG) });
    assert.equal(a.body.key, 'bg-my-ground');
    assert.equal(b.body.key, 'bg-my-ground-2');

    const chinese = await srv.api('POST', '/api/admin/battlegrounds', { form: formOf({ name: '火山' }, PNG) });
    assert.equal(chinese.body.key, 'bg-custom');

    assert.equal(
      (await srv.api('POST', '/api/admin/battlegrounds', { form: formOf({ name: 'x', key: 'astral' }, PNG) })).status,
      400,
    );

    assert.equal(
      (await srv.api(
        'POST',
        '/api/admin/battlegrounds',
        { form: formOf({ name: 'x', key: 'bg-my-ground' }, PNG) },
      )).status,
      400,
    );

    // 清单里的战场 id 就是 key，和游戏前端的结构一致
    const manifest = (await srv.api('GET', '/api/manifest')).body;
    assert.deepEqual(manifest.battlegrounds.map((g) => g.id), ['bg-my-ground', 'bg-my-ground-2', 'bg-custom']);

    // 同一张图被 3 个战场共用：删掉一个，文件还在
    await srv.api('DELETE', `/api/admin/battlegrounds/${a.body.id}`);
    assert.equal(fs.existsSync(path.join(srv.storage.dir, b.body.file)), true);
  });

  it('界面素材：替换、类型校验、恢复默认', async () => {
    const slots = (await srv.api('GET', '/api/admin/ui-assets')).body;
    assert.equal(slots.length, 11);
    assert.ok(slots.every((slot) => slot.url === null));

    assert.equal((await srv.api('PUT', '/api/admin/ui-assets/player01', { form: formOf({}, PNG) })).status, 200);
    assert.equal((await srv.api('PUT', '/api/admin/ui-assets/attackSound', { form: formOf({}, PNG) })).status, 400);
    assert.equal((await srv.api('PUT', '/api/admin/ui-assets/nope', { form: formOf({}, PNG) })).status, 404);
    assert.ok((await srv.api('GET', '/api/manifest')).body.ui.player01);

    assert.equal((await srv.api('DELETE', '/api/admin/ui-assets/player01')).status, 204);
    assert.deepEqual((await srv.api('GET', '/api/manifest')).body.ui, {});
  });

  it('替换卡面：传、换、删，清单里按卡种编号带上（基础卡牌第 3 步）', async () => {
    assert.deepEqual((await srv.api('GET', '/api/admin/card-faces')).body, []);

    // 给 2 号卡种传一张：清单里按卡种编号给出地址，文件能访问
    const put = await srv.api('PUT', '/api/admin/card-faces/2', { form: formOf({}, FACE_A) });
    assert.equal(put.status, 200);
    assert.equal(put.body.cardId, 2);
    let manifest = (await srv.api('GET', '/api/manifest')).body;
    assert.deepEqual(manifest.cardFaces, { 2: put.body.url });
    const file = path.basename(put.body.url);
    assert.equal((await fetch(`${srv.base}/files/${file}`)).status, 200);

    // 换一张：旧文件没人用了，删掉；列表里还是一条
    const replaced = await srv.api('PUT', '/api/admin/card-faces/2', { form: formOf({}, FACE_B) });
    assert.notEqual(replaced.body.url, put.body.url);
    assert.equal(fs.existsSync(path.join(srv.storage.dir, file)), false);
    assert.equal((await srv.api('GET', '/api/admin/card-faces')).body.length, 1);

    // 删掉：清单里没了（游戏改回用链上元数据里的图），文件也删了；再删一次是 404
    assert.equal((await srv.api('DELETE', '/api/admin/card-faces/2')).status, 204);
    manifest = (await srv.api('GET', '/api/manifest')).body;
    assert.deepEqual(manifest.cardFaces, {});
    assert.equal(fs.existsSync(path.join(srv.storage.dir, path.basename(replaced.body.url))), false);
    assert.equal((await srv.api('DELETE', '/api/admin/card-faces/2')).status, 404);
  });

  it('替换卡面：卡种编号不对、没传文件、格式不对返回 400，要令牌', async () => {
    assert.equal((await srv.api('PUT', '/api/admin/card-faces/0', { form: formOf({}, PNG) })).status, 400);
    assert.equal((await srv.api('PUT', '/api/admin/card-faces/abc', { form: formOf({}, PNG) })).status, 400);
    assert.equal((await srv.api('PUT', '/api/admin/card-faces/3', { form: formOf({}) })).status, 400);

    // 按文件内容认格式：说是 PNG 其实是文字 → 400；SVG 不收
    const fake = await srv.api('PUT', '/api/admin/card-faces/3', { form: formOf({}, Buffer.from('hi'), 'image/png') });
    assert.equal(fake.status, 400);
    assert.match(fake.body.error, /PNG/);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');

    assert.equal(
      (await srv.api('PUT', '/api/admin/card-faces/3', { form: formOf({}, svg, 'image/svg+xml') })).status,
      400,
    );

    assert.equal((await srv.api('PUT', '/api/admin/card-faces/3', { form: formOf({}, PNG), token: '' })).status, 401);
    assert.equal((await srv.api('GET', '/api/admin/card-faces', { token: '' })).status, 401);
    assert.deepEqual((await srv.api('GET', '/api/admin/card-faces')).body, []);
  });

  it('替换卡面和界面素材用同一张图：删掉其中一个，文件还在', async () => {
    const face = await srv.api('PUT', '/api/admin/card-faces/5', { form: formOf({}, FACE_C) });
    const slot = await srv.api('PUT', '/api/admin/ui-assets/player02', { form: formOf({}, FACE_C) });
    const file = path.join(srv.storage.dir, path.basename(face.body.url));
    assert.equal(path.basename(face.body.url), path.basename(slot.body.url));

    assert.equal((await srv.api('DELETE', '/api/admin/card-faces/5')).status, 204);
    assert.equal(fs.existsSync(file), true);
    assert.equal((await srv.api('DELETE', '/api/admin/ui-assets/player02')).status, 204);
    assert.equal(fs.existsSync(file), false);
  });

  it('不存在的文件和接口返回 404', async () => {
    assert.equal((await fetch(`${srv.base}/files/nope.png`)).status, 404);
    assert.equal((await srv.api('GET', '/api/nope')).status, 404);
  });

  it('CORS 只放行配置里的前端地址', async () => {
    const allowed = await fetch(`${srv.base}/api/manifest`, { headers: { origin: 'http://localhost:5173' } });
    const blocked = await fetch(`${srv.base}/api/manifest`, { headers: { origin: 'http://evil.test' } });
    assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:5173');
    assert.equal(blocked.headers.get('access-control-allow-origin'), null);
  });
});

describe('没配置 ADMIN_TOKEN', () => {
  it('管理接口全部关闭', async () => {
    const srv = await startServer({ adminToken: '' });
    assert.equal((await srv.api('GET', '/api/admin/me', { token: 'anything' })).status, 503);
    srv.close();
  });
});

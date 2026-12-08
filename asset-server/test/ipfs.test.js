/**
 * IPFS 接口测试（链改造阶段 C）：用假的 IPFS 节点（内存里存内容），不需要真的 Kubo。
 * 对真 Kubo 的检查见 docs/2026-10-22-阶段C-IPFS与资源服务.md 的 C6。
 * 运行：npm test
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { createApp } from '../src/app.js';
import { createRepo, openDb } from '../src/db.js';
import { IpfsError } from '../src/ipfs.js';
import { createLocalStorage } from '../src/storage.js';

const TOKEN = 'test-token';
const BASE_URL = 'http://assets.test';

// 1×1 像素的 PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

const PNG2 = Buffer.concat([PNG, Buffer.from([0])]); // 内容不同 → CID 不同

/** 由内容算出一个假 CID：bafkfake + 40 个小写字母（数字换成字母，符合 base32 CIDv1 的格式） */
const fakeCid = (buffer) => (
  `bafkfake${crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 40).replace(/[0-9]/g, (d) => 'qrstuvwxyz'[d])}`
);

/**
 * 假的 IPFS 节点：CID 由内容算出（同样的内容同一个 CID），内容和 pin 都存在内存里；down 为 true 时模拟节点连不上。
 * putElsewhere 模拟「别的资源服务实例上传过」：内容 pin 在节点上，但不在这个实例的数据库里
 */
const createFakeIpfs = () => {
  const blocks = new Map();
  const pins = new Set();
  const directories = new Set();

  const fake = {
    down: false,
    added: 0,
    pinChecks: 0,
    // 上传：存内容、pin 住，返回由内容算出的假 CID
    async add(buffer) {
      if (fake.down) throw new IpfsError('IPFS 节点连不上（测试）', 503);
      fake.added += 1;
      const cid = fakeCid(buffer);
      blocks.set(cid, Buffer.from(buffer));
      pins.add(cid);
      return cid;
    },
    // 读取：没有就和真 Kubo 的 offline 一样报 502；目录也和真 Kubo 一样报 502
    async cat(cid) {
      if (directories.has(cid)) throw new IpfsError('IPFS cat 失败：this dag node is a directory', 502);
      if (!blocks.has(cid)) throw new IpfsError(`IPFS cat 失败：block was not found locally (offline)`, 502);
      return blocks.get(cid);
    },
    // 是否 pin 住（记下被问了几次，测缓存用）
    async isPinned(cid) {
      if (fake.down) throw new IpfsError('IPFS 节点连不上（测试）', 503);
      fake.pinChecks += 1;
      return pins.has(cid);
    },
    // 模拟别的实例上传的内容：pin 在节点上，不经过这个实例的数据库。directory 为 true 时模拟一个目录
    putElsewhere(buffer, { pin = true, directory = false } = {}) {
      const cid = fakeCid(buffer);
      blocks.set(cid, Buffer.from(buffer));
      if (pin) pins.add(cid);
      if (directory) directories.add(cid);
      return cid;
    },
    // 版本号
    async version() {
      return 'fake';
    },
  };

  return fake;
};

/** 在临时目录里起一个全新的资源服务（随机端口，带假 IPFS），返回地址、请求函数、假 IPFS 和关闭函数 */
const startServer = async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asset-server-ipfs-test-'));
  const config = { publicBaseUrl: BASE_URL, corsOrigins: ['http://localhost:5173'], adminToken: TOKEN };
  const ipfs = createFakeIpfs();

  const app = createApp({
    config,
    repo: createRepo(openDb(path.join(dir, 'data'))),
    storage: createLocalStorage(path.join(dir, 'uploads')),
    ipfs,
  });

  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;

  // 发请求：默认带管理员令牌；json 会序列化成请求体，raw 原样作为请求体（测非法 JSON 用）
  const api = async (method, url, { form, json, raw, token = TOKEN } = {}) => {
    const headers = token ? { authorization: `Bearer ${token}` } : {};
    let body = form;

    if (json !== undefined || raw !== undefined) {
      headers['content-type'] = 'application/json';
      body = raw ?? JSON.stringify(json);
    }

    const res = await fetch(base + url, { method, headers, body });
    const buffer = Buffer.from(await res.arrayBuffer());
    const isJson = (res.headers.get('content-type') ?? '').includes('json');

    return {
      status: res.status,
      headers: res.headers,
      buffer,
      body: isJson && buffer.length ? JSON.parse(buffer) : null,
    };
  };

  return { base, api, ipfs, close: () => server.close() };
};

/** 组一个上传图片的表单：file 字段的内容、MIME、文件名，可选的 name 字段 */
const imageForm = (buffer = PNG, { type = 'image/png', filename = '烈焰骑士.png', name } = {}) => {
  const form = new FormData();
  form.append('file', new Blob([buffer], { type }), filename);
  if (name !== undefined) form.append('name', name);
  return form;
};

/** 一份合法的元数据表单（imageCid 由调用方给） */
const validMetadata = (imageCid) => ({
  name: '烈焰骑士',
  description: '来自火山的骑士',
  imageCid,
  element: { id: 1, name: '火' },
  nativePoints: 7,
  maxSupply: 1000,
  extraPlayCost: 1,
  manaFormula: { id: 0, params: [] },
  skills: [
    { id: 1, name: '焰斩', description: '火焰斩击', uses: 3, perRoundLimit: 1, manaCost: 2, manaRestore: 0 },
    { id: 2, name: '护盾', description: '', uses: 2, perRoundLimit: 0, manaCost: 0, manaRestore: 2 },
  ],
});

describe('IPFS 接口', () => {
  let server;
  let imageCid;

  before(async () => {
    server = await startServer();
  });

  after(() => server.close());

  it('没有令牌不能上传', async () => {
    const res = await server.api('POST', '/api/admin/ipfs/images', { form: imageForm(), token: null });
    assert.equal(res.status, 401);
  });

  it('上传卡面：返回 CID、ipfs:// 地址、浏览器地址，中文文件名不乱码', async () => {
    const res = await server.api('POST', '/api/admin/ipfs/images', { form: imageForm() });
    assert.equal(res.status, 201);
    assert.match(res.body.cid, /^bafkfake/);
    assert.equal(res.body.uri, `ipfs://${res.body.cid}`);
    assert.equal(res.body.url, `${BASE_URL}/ipfs/${res.body.cid}`);
    assert.equal(res.body.kind, 'image');
    assert.equal(res.body.mime, 'image/png');
    assert.equal(res.body.size, PNG.length);
    assert.equal(res.body.name, '烈焰骑士.png');
    imageCid = res.body.cid;
  });

  it('同一张图再传一次：CID 相同，返回 200，不重复记录', async () => {
    const res = await server.api('POST', '/api/admin/ipfs/images', { form: imageForm(PNG, { name: '另一个名字' }) });
    assert.equal(res.status, 200);
    assert.equal(res.body.cid, imageCid);
    assert.equal(res.body.name, '烈焰骑士.png'); // 保留第一次的记录
    const list = await server.api('GET', '/api/admin/ipfs?kind=image');
    assert.equal(list.body.length, 1);
  });

  it('可以用 name 字段指定列表里显示的名称', async () => {
    const res = await server.api('POST', '/api/admin/ipfs/images', { form: imageForm(PNG2, { name: '  冰霜法师  ' }) });
    assert.equal(res.status, 201);
    assert.equal(res.body.name, '冰霜法师');
  });

  it('不收 SVG，也不信浏览器报的类型（按文件内容判断）', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

    let res = await server.api(
      'POST',
      '/api/admin/ipfs/images',
      { form: imageForm(svg, { type: 'image/svg+xml', filename: 'a.svg' }) },
    );

    assert.equal(res.status, 400);

    res = await server.api(
      'POST',
      '/api/admin/ipfs/images',
      { form: imageForm(Buffer.from('不是图片'), { type: 'image/png', filename: 'fake.png' }) },
    );

    assert.equal(res.status, 400);
    assert.match(res.body.error, /PNG \/ JPG \/ WebP \/ GIF/);
  });

  it('没带文件返回 400', async () => {
    const res = await server.api('POST', '/api/admin/ipfs/images', { form: new FormData() });
    assert.equal(res.status, 400);
  });

  it('/ipfs/<CID> 返回上传过的图片，带一年缓存和 CSP', async () => {
    const res = await fetch(`${server.base}/ipfs/${imageCid}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/png');
    assert.match(res.headers.get('cache-control'), /max-age=31536000/);
    assert.match(res.headers.get('cache-control'), /immutable/);
    assert.match(res.headers.get('content-security-policy'), /default-src 'none'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), PNG);
  });

  it('/ipfs/ 只放行本服务上传过的 CID', async () => {
    const res = await fetch(`${server.base}/ipfs/bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy`);
    assert.equal(res.status, 404);
  });

  it('/ipfs/ 也放行别的实例上传、pin 在节点上的卡面和元数据（阶段 E），类型按内容判断', async () => {
    const imageCid = server.ipfs.putElsewhere(Buffer.concat([PNG, Buffer.from([7])]));
    const image = await fetch(`${server.base}/ipfs/${imageCid}`);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('content-type'), 'image/png');
    assert.match(image.headers.get('cache-control'), /immutable/);
    assert.equal(image.headers.get('etag'), `"${imageCid}"`);

    const jsonCid = server.ipfs.putElsewhere(
      Buffer.from(JSON.stringify({ name: '别处的元数据', image: `ipfs://${imageCid}` }, null, 2)),
    );

    const json = await fetch(`${server.base}/ipfs/${jsonCid}`);
    assert.equal(json.status, 200);
    assert.equal(json.headers.get('content-type'), 'application/json; charset=utf-8');
    assert.equal((await json.json()).name, '别处的元数据');

    // 同一个 CID 再取：pin 状态已经记住，不再问节点
    const checks = server.ipfs.pinChecks;
    assert.equal((await fetch(`${server.base}/ipfs/${imageCid}`)).status, 200);
    assert.equal(server.ipfs.pinChecks, checks);
  });

  it('/ipfs/ 不放行：没 pin 的、格式不对的、不是卡面也不是 JSON 的、目录', async () => {
    const unpinned = server.ipfs.putElsewhere(Buffer.concat([PNG, Buffer.from([8])]), { pin: false });

    const svg = server.ipfs.putElsewhere(
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
    );

    const jsonArray = server.ipfs.putElsewhere(Buffer.from('[1,2,3]'));
    const directory = server.ipfs.putElsewhere(Buffer.from('目录'), { directory: true });

    for (const cid of [unpinned, svg, jsonArray, directory, 'not-a-cid', 'bafk..%2F..']) {
      const res = await fetch(`${server.base}/ipfs/${cid}`);
      assert.equal(res.status, 404, cid);
    }
  });

  it('生成元数据：格式和用户定的一致，CID 能在 /ipfs/ 读回同样的 JSON', async () => {
    const res = await server.api('POST', '/api/admin/ipfs/metadata', { json: validMetadata(imageCid) });
    assert.equal(res.status, 201);
    assert.equal(res.body.kind, 'metadata');
    assert.equal(res.body.mime, 'application/json');
    assert.equal(res.body.name, '烈焰骑士');
    assert.equal(res.body.uri, `ipfs://${res.body.cid}`);

    const expected = {
      name: '烈焰骑士',
      description: '来自火山的骑士',
      image: `ipfs://${imageCid}`,
      attributes: [
        { trait_type: 'Element', value: '火' },
        { trait_type: 'Native Points', value: 7, display_type: 'number', max_value: 15 },
        { trait_type: 'Extra Play Cost', value: 1, display_type: 'number' },
        { trait_type: 'Max Supply', value: 1000, display_type: 'number' },
        { trait_type: 'Skill', value: '焰斩' },
        { trait_type: 'Skill', value: '护盾' },
      ],
      properties: {
        elementId: 1,
        extraPlayCost: 1,
        manaFormula: { id: 0, params: [] },
        skills: [
          { id: 1, name: '焰斩', description: '火焰斩击', uses: 3, perRoundLimit: 1, manaCost: 2, manaRestore: 0 },
          { id: 2, name: '护盾', description: '', uses: 2, perRoundLimit: 0, manaCost: 0, manaRestore: 2 },
        ],
      },
    };

    assert.deepEqual(res.body.metadata, expected);

    const stored = await fetch(`${server.base}/ipfs/${res.body.cid}`);
    assert.equal(stored.headers.get('content-type'), 'application/json; charset=utf-8');
    const text = await stored.text();
    assert.equal(text, JSON.stringify(expected, null, 2)); // 存的就是两格缩进的 JSON
    assert.equal(res.body.size, Buffer.byteLength(text));

    // 同样的表单再生成一次：同一个 CID，返回 200
    const again = await server.api('POST', '/api/admin/ipfs/metadata', { json: validMetadata(imageCid) });
    assert.equal(again.status, 200);
    assert.equal(again.body.cid, res.body.cid);
  });

  it('不填说明时元数据里没有 description；不填技能时 skills 为空；不填额外消耗和公式时按 0 和默认公式', async () => {
    const res = await server.api('POST', '/api/admin/ipfs/metadata', {
      json: {
        ...validMetadata(imageCid),
        name: '无说明',
        description: '',
        skills: undefined,
        extraPlayCost: undefined,
        manaFormula: undefined,
      },
    });

    assert.equal(res.status, 201);
    assert.equal('description' in res.body.metadata, false);
    assert.deepEqual(res.body.metadata.properties.skills, []);
    assert.equal(res.body.metadata.properties.extraPlayCost, 0);
    assert.deepEqual(res.body.metadata.properties.manaFormula, { id: 0, params: [] });
    assert.equal(res.body.metadata.attributes.length, 4);
  });

  it('技能的每回合上限、Mana 消耗、回 Mana 点数不填时按 0；非默认公式可以带参数', async () => {
    const res = await server.api('POST', '/api/admin/ipfs/metadata', {
      json: {
        ...validMetadata(imageCid),
        name: '默认值',
        manaFormula: { id: 2, params: [-1, 0, 3, 2_147_483_647] },
        skills: [{ id: 1, name: '焰斩', uses: 1 }],
      },
    });

    assert.equal(res.status, 201);

    assert.deepEqual(res.body.metadata.properties.skills, [
      { id: 1, name: '焰斩', description: '', uses: 1, perRoundLimit: 0, manaCost: 0, manaRestore: 0 },
    ]);

    assert.deepEqual(res.body.metadata.properties.manaFormula, { id: 2, params: [-1, 0, 3, 2_147_483_647] });
  });

  it('名称按字节算：32 个汉字（96 字节）可以，33 个（99 字节）不行', async () => {
    const ok = await server.api(
      'POST',
      '/api/admin/ipfs/metadata',
      { json: { ...validMetadata(imageCid), name: '火'.repeat(32) } },
    );

    assert.equal(ok.status, 201);

    const tooLong = await server.api(
      'POST',
      '/api/admin/ipfs/metadata',
      { json: { ...validMetadata(imageCid), name: '火'.repeat(33) } },
    );

    assert.equal(tooLong.status, 400);
    assert.match(tooLong.body.error, /卡种名称/);
  });

  it('和合约规则一致的各项校验', async () => {
    const cases = [
      [{ name: '' }, /卡种名称/],
      [{ nativePoints: 0 }, /原生值/],
      [{ nativePoints: 16 }, /原生值/],
      [{ nativePoints: '7' }, /原生值/],
      [{ maxSupply: 0 }, /发行上限/],
      [{ maxSupply: 1_000_001 }, /发行上限/],
      [{ element: { id: 0, name: '火' } }, /属性编号/],
      [{ element: { id: 1, name: '' } }, /属性名称/],
      [{ skills: [1, 2, 3, 4, 5, 6].map((id) => ({ id, name: `技能${id}` })) }, /最多 5 个/],
      [{ skills: [{ id: 1, name: 'a', uses: 1 }, { id: 1, name: 'b', uses: 1 }] }, /重复/],
      [{ skills: [{ id: 1, name: 'a', description: 'x'.repeat(513) }] }, /说明最多 512 字节/],
      [{ skills: [{ id: 1, name: 'a' }] }, /使用次数/],
      [{ skills: [{ id: 1, name: 'a', uses: 0 }] }, /使用次数/],
      [{ skills: [{ id: 1, name: 'a', uses: 256 }] }, /使用次数/],
      [{ skills: [{ id: 1, name: 'a', uses: 2, perRoundLimit: 3 }] }, /每回合上限/],
      [{ skills: [{ id: 1, name: 'a', uses: 2, manaCost: 256 }] }, /Mana 消耗/],
      [{ skills: [{ id: 1, name: 'a', uses: 2, manaRestore: -1 }] }, /回 Mana 点数/],
      [{ extraPlayCost: -1 }, /额外出牌消耗/],
      [{ extraPlayCost: 256 }, /额外出牌消耗/],
      [{ manaFormula: { id: 256, params: [] } }, /公式编号/],
      [{ manaFormula: { id: 0, params: [1] } }, /不能带参数/],
      [{ manaFormula: { id: 1, params: [1, 2, 3, 4, 5] } }, /最多 4 个参数/],
      [{ manaFormula: { id: 1, params: [1.5] } }, /第 1 个参数/],
      [{ manaFormula: { id: 1, params: [2_147_483_648] } }, /第 1 个参数/],
      [{ description: '说'.repeat(1001) }, /卡种说明/],
      [{ imageCid: 'bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy' }, /imageCid/],
    ];

    for (const [patch, error] of cases) {
      const res = await server.api(
        'POST',
        '/api/admin/ipfs/metadata',
        { json: { ...validMetadata(imageCid), ...patch } },
      );

      assert.equal(res.status, 400, JSON.stringify(patch));
      assert.match(res.body.error, error, JSON.stringify(patch));
    }
  });

  it('imageCid 必须是图片，不能是元数据的 CID', async () => {
    const meta = await server.api(
      'POST',
      '/api/admin/ipfs/metadata',
      { json: { ...validMetadata(imageCid), name: '元数据当图片' } },
    );

    const res = await server.api(
      'POST',
      '/api/admin/ipfs/metadata',
      { json: { ...validMetadata(meta.body.cid), name: '套娃' } },
    );

    assert.equal(res.status, 400);
  });

  it('请求体不是合法 JSON 返回 400', async () => {
    const res = await server.api('POST', '/api/admin/ipfs/metadata', { raw: '{"name": ' });
    assert.equal(res.status, 400);
    assert.equal(res.body.error, '请求内容不是合法的 JSON');
  });

  it('列表：新的在前，kind 只能是 image 或 metadata', async () => {
    const all = await server.api('GET', '/api/admin/ipfs');
    assert.ok(all.body.length >= 4);
    assert.ok(all.body.every((o) => o.uri === `ipfs://${o.cid}` && o.url === `${BASE_URL}/ipfs/${o.cid}`));
    const metas = await server.api('GET', '/api/admin/ipfs?kind=metadata');
    assert.ok(metas.body.every((o) => o.kind === 'metadata'));
    const bad = await server.api('GET', '/api/admin/ipfs?kind=video');
    assert.equal(bad.status, 400);
  });

  it('IPFS 节点连不上：返回 503 和提示，不写数据库', async () => {
    server.ipfs.down = true;

    try {
      const before = (await server.api('GET', '/api/admin/ipfs')).body.length;

      const res = await server.api(
        'POST',
        '/api/admin/ipfs/images',
        { form: imageForm(Buffer.concat([PNG, Buffer.from([1, 2])])) },
      );

      assert.equal(res.status, 503);
      assert.match(res.body.error, /IPFS 节点连不上/);
      const afterCount = (await server.api('GET', '/api/admin/ipfs')).body.length;
      assert.equal(afterCount, before);
    } finally {
      server.ipfs.down = false;
    }
  });
});

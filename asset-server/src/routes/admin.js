/**
 * 管理接口（都要带令牌，鉴权在 app.js 里挂）。
 *   卡牌   GET/POST /cards           PATCH/DELETE /cards/:id
 *   战场   GET/POST /battlegrounds   PATCH/DELETE /battlegrounds/:id
 *   素材   GET /ui-assets            PUT/DELETE /ui-assets/:key（DELETE = 恢复游戏内置的默认资源）
 * 新增 / 修改用 multipart/form-data：文件字段名 file，其它字段 name、enabled、sortOrder（战场还可以传 key）。
 */
import { Router } from 'express';
import multer from 'multer';

import { UI_SLOTS } from '../db.js';
import { AUDIO_TYPES, IMAGE_TYPES } from '../storage.js';

export const MAX_FILE_SIZE = 10 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: 1 },
}).single('file');

/** 业务校验失败统一抛这个，错误处理中间件会转成 400 */
export class BadRequest extends Error {
  // message 是返回给前端的错误信息，状态码固定 400
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

/** 把表单里的 'true' / '1' 等转成布尔；没传或是空字符串返回 undefined（表示不修改） */
const parseBool = (value) => {
  if (value === undefined || value === '') return undefined;
  return value === true || value === 'true' || value === '1';
};

/** 把表单里的数字字符串转成整数，不是整数就报 400；没传返回 undefined */
const parseInteger = (value) => {
  if (value === undefined || value === '') return undefined;
  const number = Number(value);
  if (!Number.isInteger(number)) throw new BadRequest('排序值必须是整数');
  return number;
};

/** 校验名称：去掉首尾空格，最多 60 个字；required 为 true 时不能为空 */
const parseName = (value, required) => {
  const name = typeof value === 'string' ? value.trim() : '';

  if (!name) {
    if (required) throw new BadRequest('名称不能为空');
    return undefined;
  }

  if (name.length > 60) throw new BadRequest('名称最多 60 个字');
  return name;
};

/** 检查上传文件的 MIME 类型在不在允许列表里，不在就报 400 并列出支持的格式 */
const checkType = (file, allowed, what) => {
  if (!allowed[file.mimetype]) {
    throw new BadRequest(`${what}只支持 ${Object.values(allowed).filter((v, i, a) => a.indexOf(v) === i).join(' / ')} 格式`);
  }
};

const BG_KEY = /^bg-[a-z0-9-]{1,40}$/;

/** 战场 key：用户给了就校验，没给就按英文名生成，重名时加 -2、-3 */
const makeBattlegroundKey = (repo, requestedKey, name) => {
  if (requestedKey) {
    if (!BG_KEY.test(requestedKey)) throw new BadRequest('战场 key 只能是 bg- 开头的小写字母、数字、连字符');
    if (repo.battlegrounds.keyExists(requestedKey)) throw new BadRequest(`战场 key「${requestedKey}」已存在`);
    return requestedKey;
  }

  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'custom';
  let key = `bg-${slug}`;
  for (let n = 2; repo.battlegrounds.keyExists(key); n += 1) key = `bg-${slug}-${n}`;
  return key;
};

/** 创建管理接口路由。鉴权在 app.js 里挂，这里只管业务 */
export const adminRouter = ({ repo, storage, fileUrl }) => {
  const router = Router();

  /** 旧文件没人引用了才删 */
  const release = (file) => {
    if (file && repo.fileRefCount(file) === 0) storage.remove(file);
  };

  // 给记录加上图片的完整地址
  const withUrl = (item) => ({ ...item, image: fileUrl(item.file) });

  // GET /me：只用来校验令牌，后台登录时调用
  router.get('/me', (req, res) => res.json({ ok: true }));

  /** 卡牌和战场的增删改查是一样的，战场多一个 key */
  const registerCollection = (path, coll, { label, withKey }) => {
    // GET 列表：全部记录（包括停用的）
    router.get(`/${path}`, (req, res) => res.json(coll.list().map(withUrl)));

    // POST 新增：必须有名称和图片；战场还会生成或校验 key
    router.post(`/${path}`, upload, (req, res) => {
      const name = parseName(req.body.name, true);
      if (!req.file) throw new BadRequest(`请上传${label}图片`);
      checkType(req.file, IMAGE_TYPES, `${label}图片`);

      const item = coll.insert({
        ...(withKey && { key: makeBattlegroundKey(repo, req.body.key?.trim(), name) }),
        name,
        file: storage.save(req.file.buffer, req.file.mimetype),
        enabled: parseBool(req.body.enabled) ?? true,
        sortOrder: parseInteger(req.body.sortOrder) ?? coll.count(),
      });

      res.status(201).json(withUrl(item));
    });

    // PATCH 修改：字段都可选，可以换图；换图后没人引用的旧文件会被删掉
    router.patch(`/${path}/:id`, upload, (req, res) => {
      const current = coll.get(Number(req.params.id));
      if (!current) return res.status(404).json({ error: `${label}不存在` });

      let file;

      if (req.file) {
        checkType(req.file, IMAGE_TYPES, `${label}图片`);
        file = storage.save(req.file.buffer, req.file.mimetype);
      }

      const item = coll.update(current.id, {
        name: parseName(req.body.name, false),
        file,
        enabled: parseBool(req.body.enabled),
        sortOrder: parseInteger(req.body.sortOrder),
      });

      if (file && file !== current.file) release(current.file);
      return res.json(withUrl(item));
    });

    // DELETE 删除记录，没人引用的文件一起删掉
    router.delete(`/${path}/:id`, (req, res) => {
      const current = coll.get(Number(req.params.id));
      if (!current) return res.status(404).json({ error: `${label}不存在` });

      coll.remove(current.id);
      release(current.file);
      return res.status(204).end();
    });
  };

  registerCollection('cards', repo.cards, { label: '卡牌' });
  registerCollection('battlegrounds', repo.battlegrounds, { label: '战场', withKey: true });

  // GET 全部 11 个界面素材槽位，以及当前替换成的文件地址（没替换是 null）
  router.get('/ui-assets', (req, res) => {
    res.json(Object.entries(UI_SLOTS).map(([key, slot]) => {
      const override = repo.ui.get(key);

      return {
        key,
        ...slot,
        url: override ? fileUrl(override.file) : null,
        updatedAt: override?.updatedAt ?? null,
      };
    }));
  });

  // PUT 替换某个槽位的文件，图片槽位只收图片、音效槽位只收音频
  router.put('/ui-assets/:key', upload, (req, res) => {
    const slot = UI_SLOTS[req.params.key];
    if (!slot) return res.status(404).json({ error: '没有这个素材槽位' });
    if (!req.file) throw new BadRequest('请上传文件');
    checkType(req.file, slot.kind === 'audio' ? AUDIO_TYPES : IMAGE_TYPES, slot.kind === 'audio' ? '音效' : '图片');

    const previous = repo.ui.get(req.params.key);
    const file = storage.save(req.file.buffer, req.file.mimetype);
    repo.ui.set(req.params.key, file);
    if (previous && previous.file !== file) release(previous.file);
    return res.json({ key: req.params.key, ...slot, url: fileUrl(file) });
  });

  // DELETE 恢复默认：删掉替换记录，游戏改用自己打包的内置资源
  router.delete('/ui-assets/:key', (req, res) => {
    if (!UI_SLOTS[req.params.key]) return res.status(404).json({ error: '没有这个素材槽位' });

    const previous = repo.ui.get(req.params.key);
    repo.ui.remove(req.params.key);
    if (previous) release(previous.file);
    return res.status(204).end();
  });

  return router;
};

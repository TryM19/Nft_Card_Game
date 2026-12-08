/**
 * IPFS 相关接口（链改造阶段 C）：给链上卡种准备卡面图片和元数据 JSON。
 *   管理（要令牌，挂在 /api/admin/ipfs）：
 *     POST /images     上传卡面图片（multipart/form-data，文件字段 file，可选字段 name）
 *     POST /metadata   按表单生成元数据 JSON 并上传（application/json）
 *     GET  /           列出上传过的内容（可选 ?kind=image 或 ?kind=metadata）
 *   公共（挂在 /ipfs）：
 *     GET  /:cid       读出我们自己的内容（本服务上传过的，或 pin 在我们 IPFS 节点上的），浏览器用它显示卡面、查看元数据
 * 上链顺序：先传图片拿到图片 CID → 再生成元数据拿到元数据 CID → 后台页面调合约 createCardType(…, 元数据 CID)。
 * 只增不删：链上卡种可能已经用了某个 CID，删了卡就没有图（见 db.js 的 ipfs_objects 表）。
 */
import express, { Router } from 'express';
import multer from 'multer';

import { BadRequest, MAX_FILE_SIZE } from './admin.js';

// 卡面图片允许的格式。不收 SVG：SVG 里能写脚本，卡面会被钱包、NFT 市场拿去显示，不冒这个险
export const CARD_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

// 和卡牌合约 AvaxGodsCardsV2 的限制保持一致，免得生成一个上不了链的元数据
export const LIMITS = {
  nameBytes: 96, // MAX_NAME_BYTES：卡种、属性、技能的名称，按 UTF-8 字节算（一个汉字 3 字节）
  skillDescriptionBytes: 512, // MAX_DESCRIPTION_BYTES：技能说明
  skills: 5, // MAX_SKILLS_PER_CARD
  nativePoints: 15, // MAX_NATIVE_POINTS（最小 1）
  maxSupply: 1_000_000, // MAX_SUPPLY_LIMIT（最小 1）
  formulaParams: 4, // MAX_FORMULA_PARAMS：Mana 回复公式最多几个参数（对战改造 v2 加）
  descriptionChars: 1000, // 卡种说明只在元数据里、链上没有，这里自己定的上限
};

const MAX_UINT8 = 255; // 合约里额外出牌消耗、公式编号、技能次数 / 每回合上限 / Mana 消耗 / 回 Mana 点数是 uint8
const MAX_UINT32 = 4_294_967_295; // 合约里属性编号、技能编号是 uint32
const MIN_INT32 = -2_147_483_648; // 公式参数是 int32
const MAX_INT32 = 2_147_483_647;

// defParamCharset: 'utf8'：中文文件名不会变成乱码（默认按 latin1 解析）
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: 1 },
  defParamCharset: 'utf8',
}).single('file');

/** 按文件开头的字节判断图片格式（不信浏览器报的类型），认不出来返回 null */
export const sniffImageType = (buffer) => {
  const startsWith = (bytes, offset = 0) => bytes.every((b, i) => buffer[offset + i] === b);
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith([0x47, 0x49, 0x46, 0x38])) return 'image/gif'; // GIF8
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp'; // RIFF....WEBP
  return null;
};

/** UTF-8 字节数（合约按字节限制名称长度） */
const utf8Bytes = (text) => Buffer.byteLength(text, 'utf8');

/** 校验名称：1 ~ 96 字节的字符串，原样保留（合约逐字节比较，也不去首尾空格） */
const checkName = (value, label) => {
  if (typeof value !== 'string' || value.length === 0 || utf8Bytes(value) > LIMITS.nameBytes) {
    throw new BadRequest(`${label}不能为空，最多 ${LIMITS.nameBytes} 字节（约 32 个汉字）`);
  }

  return value;
};

/** 校验整数在 min ~ max 之间（JSON 里必须是数字，不收字符串） */
const checkInt = (value, min, max, label) => {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new BadRequest(`${label}必须是 ${min} ~ ${max} 的整数`);
  }

  return value;
};

/**
 * 按表单生成卡种的元数据 JSON（返回对象）。校验规则和卡牌合约 v2 的 createCardType 一致；
 * imageExists(cid) 用来确认图片是本服务上传过的（这样图片一定 pin 在我们的节点上）。
 * 格式（10-22 用户定）：键名用 ERC-1155 / 钱包通用的英文，值用表单里填的中文；properties 里记链上编号。
 * 对战改造（10-26）加了卡种创建后不能改的对战数值：额外出牌消耗、Mana 回复公式（编号 + 参数），
 * 以及每个技能的使用次数、每回合上限（0 = 不限）、Mana 消耗、回 Mana 点数。
 * 字段顺序固定，同样的表单总是生成一模一样的 JSON，也就是同一个 CID。
 */
export const buildCardMetadata = (input, imageExists) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new BadRequest('请求内容必须是 JSON 对象');

  const name = checkName(input.name, '卡种名称');

  const description = input.description ?? '';

  if (typeof description !== 'string' || description.length > LIMITS.descriptionChars) {
    throw new BadRequest(`卡种说明最多 ${LIMITS.descriptionChars} 个字`);
  }

  if (typeof input.imageCid !== 'string' || !imageExists(input.imageCid)) {
    throw new BadRequest('imageCid 必须是本服务上传过的卡面图片的 CID（先调 POST /api/admin/ipfs/images）');
  }

  const element = input.element ?? {};
  const elementId = checkInt(element.id, 1, MAX_UINT32, '属性编号');
  const elementName = checkName(element.name, '属性名称');

  const nativePoints = checkInt(input.nativePoints, 1, LIMITS.nativePoints, '原生值');
  const maxSupply = checkInt(input.maxSupply, 1, LIMITS.maxSupply, '发行上限');
  const extraPlayCost = checkInt(input.extraPlayCost ?? 0, 0, MAX_UINT8, '额外出牌消耗');

  const formula = input.manaFormula ?? {};
  const formulaId = checkInt(formula.id ?? 0, 0, MAX_UINT8, 'Mana 回复公式编号');
  const formulaParams = formula.params ?? [];

  if (!Array.isArray(formulaParams) || formulaParams.length > LIMITS.formulaParams) {
    throw new BadRequest(`Mana 回复公式最多 ${LIMITS.formulaParams} 个参数`);
  }

  if (formulaId === 0 && formulaParams.length > 0) throw new BadRequest('默认的 Mana 回复公式（编号 0）不能带参数');
  formulaParams.forEach((param, i) => checkInt(param, MIN_INT32, MAX_INT32, `Mana 回复公式第 ${i + 1} 个参数`));

  const skills = input.skills ?? [];
  if (!Array.isArray(skills) || skills.length > LIMITS.skills) throw new BadRequest(`技能最多 ${LIMITS.skills} 个`);
  const seen = new Set();

  const skillList = skills.map((skill, i) => {
    const label = `第 ${i + 1} 个技能`;
    const id = checkInt(skill?.id, 1, MAX_UINT32, `${label}的编号`);
    if (seen.has(id)) throw new BadRequest(`技能编号 ${id} 重复了`);
    seen.add(id);
    const skillDescription = skill.description ?? '';

    if (typeof skillDescription !== 'string' || utf8Bytes(skillDescription) > LIMITS.skillDescriptionBytes) {
      throw new BadRequest(`${label}的说明最多 ${LIMITS.skillDescriptionBytes} 字节`);
    }

    const uses = checkInt(skill.uses, 1, MAX_UINT8, `${label}的使用次数`);

    return {
      id,
      name: checkName(skill.name, `${label}的名称`),
      description: skillDescription,
      uses,
      perRoundLimit: checkInt(skill.perRoundLimit ?? 0, 0, uses, `${label}的每回合上限（0 = 不限，不能超过使用次数）`),
      manaCost: checkInt(skill.manaCost ?? 0, 0, MAX_UINT8, `${label}的 Mana 消耗`),
      manaRestore: checkInt(skill.manaRestore ?? 0, 0, MAX_UINT8, `${label}的回 Mana 点数`),
    };
  });

  return {
    name,
    ...(description && { description }),
    image: `ipfs://${input.imageCid}`,
    attributes: [
      { trait_type: 'Element', value: elementName },
      { trait_type: 'Native Points', value: nativePoints, display_type: 'number', max_value: LIMITS.nativePoints },
      { trait_type: 'Extra Play Cost', value: extraPlayCost, display_type: 'number' },
      { trait_type: 'Max Supply', value: maxSupply, display_type: 'number' },
      ...skillList.map((skill) => ({ trait_type: 'Skill', value: skill.name })),
    ],
    properties: {
      elementId,
      extraPlayCost,
      manaFormula: { id: formulaId, params: formulaParams },
      skills: skillList,
    },
  };
};

/** 创建 IPFS 管理接口路由（鉴权在 app.js 里挂）。ipfsUrl(cid) 把 CID 变成浏览器能打开的地址 */
export const ipfsAdminRouter = ({ repo, ipfs, ipfsUrl }) => {
  const router = Router();

  // 给记录加上 ipfs:// 地址（写进元数据、合约用）和浏览器能打开的地址
  const withLinks = (item) => ({ ...item, uri: `ipfs://${item.cid}`, url: ipfsUrl(item.cid) });

  // GET 列表：上传过的图片和元数据，新的在前；?kind=image 或 ?kind=metadata 只列一类
  router.get('/', (req, res) => {
    const { kind } = req.query;

    if (kind !== undefined && kind !== 'image' && kind !== 'metadata') {
      throw new BadRequest('kind 只能是 image 或 metadata');
    }

    res.json(repo.ipfs.list(kind).map(withLinks));
  });

  // POST 上传卡面图片：按文件内容判断格式，传到 IPFS 并 pin 住。新上传返回 201，同样的图片传过返回 200（CID 相同）
  router.post('/images', upload, async (req, res) => {
    if (!req.file) throw new BadRequest('请上传卡面图片');
    const mime = sniffImageType(req.file.buffer);
    if (!mime || !CARD_IMAGE_TYPES.includes(mime)) throw new BadRequest('卡面图片只支持 PNG / JPG / WebP / GIF 格式');

    const label = (typeof req.body.name === 'string' && req.body.name.trim()) || req.file.originalname || 'image';
    const cid = await ipfs.add(req.file.buffer, req.file.originalname || 'image');

    const { item, created } = repo.ipfs.add({
      cid,
      kind: 'image',
      mime,
      size: req.file.size,
      name: label.slice(0, 100),
    });

    res.status(created ? 201 : 200).json(withLinks(item));
  });

  // POST 生成元数据：校验表单 → 生成 JSON → 传到 IPFS 并 pin 住。返回元数据 CID（上链用）和 JSON 本身
  router.post('/metadata', express.json({ limit: '64kb' }), async (req, res) => {
    const imageExists = (cid) => repo.ipfs.get(cid)?.kind === 'image';
    const metadata = buildCardMetadata(req.body, imageExists);
    const bytes = Buffer.from(JSON.stringify(metadata, null, 2), 'utf8');

    const cid = await ipfs.add(bytes, 'metadata.json');

    const { item, created } = repo.ipfs.add({
      cid,
      kind: 'metadata',
      mime: 'application/json',
      size: bytes.length,
      name: metadata.name,
    });

    res.status(created ? 201 : 200).json({ ...withLinks(item), metadata });
  });

  return router;
};

// CIDv0（Qm…）或 base32 的 CIDv1（b…），其它格式不去问节点
const CID_PATTERN = /^(Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{20,100})$/;

/** 内容是不是一个 JSON 对象（元数据都是对象） */
const isJsonObject = (buffer) => {
  try {
    const value = JSON.parse(buffer.toString('utf8'));
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  } catch {
    return false;
  }
};

/**
 * 创建 IPFS 公共路由：只放行我们自己的内容，从本机节点读出来返回（不当谁都能用的公共网关）。
 * 「我们自己的」= 本服务数据库里记过的，或者 pin 在我们 IPFS 节点上的（阶段 E 加：换了资源服务实例、数据库不同时也能显示卡面）。
 * 数据库里没记的，类型按内容判断，只返回卡面图片和 JSON，其它（比如 Kubo 自带的空目录）一律 404
 */
export const ipfsPublicRouter = ({ repo, ipfs }) => {
  const router = Router();
  const pinned = new Set(); // 确认过 pin 住的 CID。pin 只增不删（见 db.js），记住就不用每次问节点

  // GET /:cid：内容由 CID 决定、永远不变，所以强缓存一年；CSP 禁脚本，和 /files 一样
  router.get('/:cid', async (req, res) => {
    const { cid } = req.params;
    const notFound = () => res.status(404).json({ error: '没有这个 CID（这里只能看我们自己上传、pin 住的内容）' });
    const item = repo.ipfs.get(cid);

    let content;
    let mime = item?.mime;

    if (item) {
      content = await ipfs.cat(cid);
    } else {
      if (!CID_PATTERN.test(cid)) return notFound();

      if (!pinned.has(cid)) {
        if (!(await ipfs.isPinned(cid))) return notFound();
        pinned.add(cid);
      }

      try {
        content = await ipfs.cat(cid);
      } catch (err) {
        if (err.status === 502) return notFound(); // 比如 pin 住的是目录，读不出文件内容
        throw err;
      }

      const image = sniffImageType(content);
      mime = image && CARD_IMAGE_TYPES.includes(image) ? image : isJsonObject(content) ? 'application/json' : null;
      if (!mime) return notFound();
    }

    res.set({
      'Content-Type': mime === 'application/json' ? 'application/json; charset=utf-8' : mime,
      'Cache-Control': 'public, max-age=31536000, immutable',
      ETag: `"${cid}"`,
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
      'X-Content-Type-Options': 'nosniff',
    });

    return res.send(content);
  });

  return router;
};

/**
 * 替换卡面（基础卡牌第 3 步，11-04；要令牌，挂在 /api/admin/card-faces）。
 * 链上卡种的卡面写在元数据里，卡种上了链就换不了；后台可以给某个卡种传一张替换图，游戏有替换图就显示它，
 * 资源清单 /api/manifest 的 cardFaces 提供这些替换图。没有替换记录时由游戏选取默认卡面。
 *   GET    /           列出全部替换卡面 [{ cardId, url, updatedAt }]
 *   PUT    /:cardId    传 / 换一张（multipart/form-data，文件字段 file）
 *   DELETE /:cardId    删掉替换图，恢复游戏默认卡面
 * cardId 是卡牌合约 v2 里的卡种编号（从 1 开始）。这里不查链：卡种由后台从链上读到的卡种里选。
 * 图片格式和链上卡种的卡面一样只收 PNG / JPG / WebP / GIF，按文件内容认（不信浏览器报的类型），不收 SVG。
 */
import { Router } from 'express';
import multer from 'multer';

import { BadRequest, MAX_FILE_SIZE } from './admin.js';
import { CARD_IMAGE_TYPES, sniffImageType } from './ipfs.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: 1 },
}).single('file');

// 卡种编号：不以 0 开头的正整数，最多 10 位（链上的卡种编号从 1 开始往上加）
const CARD_ID = /^[1-9]\d{0,9}$/;

/** 校验路径里的卡种编号，不对就报 400，对了返回数字 */
const parseCardId = (value) => {
  if (!CARD_ID.test(value)) throw new BadRequest('卡种编号必须是正整数');
  return Number(value);
};

/** 创建替换卡面的管理路由。鉴权在 app.js 里挂，这里只管业务 */
export const cardFacesAdminRouter = ({ repo, storage, fileUrl }) => {
  const router = Router();

  /** 旧文件没人引用了才删（同一张图可能还有别的卡种、界面素材在用） */
  const release = (file) => {
    if (file && repo.fileRefCount(file) === 0) storage.remove(file);
  };

  // 数据库记录 → 接口返回的样子（文件名换成完整地址）
  const toResponse = (item) => ({ cardId: item.cardId, url: fileUrl(item.file), updatedAt: item.updatedAt });

  // GET 列表：按卡种编号排
  router.get('/', (req, res) => res.json(repo.cardFaces.list().map(toResponse)));

  // PUT 传 / 换：先按内容认图片格式，再存文件、记下来；换掉的旧文件没人用了就删
  router.put('/:cardId', upload, (req, res) => {
    const cardId = parseCardId(req.params.cardId);
    if (!req.file) throw new BadRequest('请上传卡面图片');
    const mime = sniffImageType(req.file.buffer);
    if (!mime || !CARD_IMAGE_TYPES.includes(mime)) throw new BadRequest('卡面图片只支持 PNG / JPG / WebP / GIF 格式');

    const previous = repo.cardFaces.get(cardId);
    const file = storage.save(req.file.buffer, mime);
    repo.cardFaces.set(cardId, file);
    if (previous && previous.file !== file) release(previous.file);
    return res.json(toResponse(repo.cardFaces.get(cardId)));
  });

  // DELETE 删掉替换记录，文件没人用了一起删
  router.delete('/:cardId', (req, res) => {
    const cardId = parseCardId(req.params.cardId);
    const previous = repo.cardFaces.get(cardId);
    if (!previous) return res.status(404).json({ error: '这个卡种没有替换卡面' });

    repo.cardFaces.remove(cardId);
    release(previous.file);
    return res.status(204).end();
  });

  return router;
};

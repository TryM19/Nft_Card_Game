/**
 * 文件存储：本地磁盘版。
 * 文件名取内容的 SHA-256 前 20 位，同一张图只存一份，而且文件内容不变 URL 就不变，
 * 所以 /files 可以放心设置一年的强缓存。
 * 以后要换成 OSS / S3 / R2，只需要实现同样的 save / remove 两个方法。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const IMAGE_TYPES = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
};

export const AUDIO_TYPES = {
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/wave': '.wav',
  'audio/ogg': '.ogg',
};

const EXT_BY_TYPE = { ...IMAGE_TYPES, ...AUDIO_TYPES };

/** 导入脚本读的是本地文件，没有 MIME，按扩展名反查 */
export const TYPE_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
};

/** 创建本地磁盘存储，返回 { dir, save, remove }。以后换成云存储，只要实现同样的方法 */
export const createLocalStorage = (dir) => {
  fs.mkdirSync(dir, { recursive: true });

  return {
    dir,

    /** 保存文件，返回文件名 */
    save(buffer, mimeType) {
      const ext = EXT_BY_TYPE[mimeType];
      if (!ext) throw new Error(`不支持的文件类型：${mimeType}`);

      const name = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 20) + ext;
      const target = path.join(dir, name);
      if (!fs.existsSync(target)) fs.writeFileSync(target, buffer);
      return name;
    },

    /** basename 防止 ../ 之类的路径穿越 */
    remove(name) {
      fs.rmSync(path.join(dir, path.basename(name)), { force: true });
    },
  };
};

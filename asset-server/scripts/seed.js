/**
 * 导入脚本：把游戏前端现有的资源（client/src/assets）导入资源服务，导入后游戏和改造前一模一样。
 *   npm run seed            数据库是空的才导入
 *   npm run seed -- --force 清空卡牌、战场、界面素材后重新导入
 */
import fs from 'node:fs';
import path from 'node:path';

import { loadConfig } from '../src/config.js';
import { createRepo, openDb, UI_SLOTS } from '../src/db.js';
import { createLocalStorage, TYPE_BY_EXT } from '../src/storage.js';

// 战场的顺序、key、名称和 client/src/assets/index.js 里的 battlegrounds 完全一致
const BATTLEGROUNDS = [
  { key: 'bg-saiman', name: 'Saiman', file: 'background/saiman.jpg' },
  { key: 'bg-astral', name: 'Astral', file: 'background/astral.jpg' },
  { key: 'bg-eoaalien', name: 'Eoaalien', file: 'background/eoaalien.jpg' },
  { key: 'bg-panight', name: 'Panight', file: 'background/panight.jpg' },
];

// 界面素材槽位 -> client/src/assets 里的文件
const UI_FILES = {
  logo: 'logo.svg',
  heroImg: 'background/hero-img.jpg',
  landing: 'background/landing.jpg',
  player01: 'player01.png',
  player02: 'player02.png',
  attack: 'attack.png',
  defense: 'defense.png',
  alertIcon: 'alertIcon.svg',
  attackSound: 'sounds/attack.wav',
  defenseSound: 'sounds/defense.mp3',
  explosion: 'sounds/explosion.mp3',
};

const config = loadConfig();
const repo = createRepo(openDb(config.dataDir));
const storage = createLocalStorage(config.uploadDir);
const force = process.argv.includes('--force');

if (!fs.existsSync(config.clientAssetsDir)) {
  console.error(`找不到游戏前端资源目录：${config.clientAssetsDir}（可以用 CLIENT_ASSETS_DIR 指定）`);
  process.exit(1);
}

if (repo.cards.count() > 0 || repo.battlegrounds.count() > 0) {
  if (!force) {
    console.log('数据库里已经有数据，跳过导入。要清空后重新导入：npm run seed -- --force');
    process.exit(0);
  }

  repo.cards.list().forEach((card) => repo.cards.remove(card.id));
  repo.battlegrounds.list().forEach((ground) => repo.battlegrounds.remove(ground.id));
  Object.keys(UI_SLOTS).forEach((key) => repo.ui.remove(key));
}

/** 把 client/src/assets 下的一个文件存进资源服务，返回存储后的文件名 */
const importFile = (relativePath) => {
  const fullPath = path.join(config.clientAssetsDir, relativePath);
  const type = TYPE_BY_EXT[path.extname(fullPath).toLowerCase()];
  return storage.save(fs.readFileSync(fullPath), type);
};

// 卡牌：assets 根目录下大写字母开头的 png。按文件名排序，正好和前端 allCards 的顺序一致
const cardFiles = fs.readdirSync(config.clientAssetsDir).filter((name) => /^[A-Z].*\.png$/.test(name)).sort();

cardFiles.forEach((name, index) => {
  repo.cards.insert({ name: path.basename(name, '.png').replace(/_/g, ' '), file: importFile(name), sortOrder: index });
});

BATTLEGROUNDS.forEach((ground, index) => {
  repo.battlegrounds.insert({ key: ground.key, name: ground.name, file: importFile(ground.file), sortOrder: index });
});

Object.entries(UI_FILES).forEach(([key, file]) => repo.ui.set(key, importFile(file)));

console.log(`导入完成：卡牌 ${cardFiles.length} 张，战场 ${BATTLEGROUNDS.length} 个，界面素材 ${Object.keys(UI_FILES).length} 个`);

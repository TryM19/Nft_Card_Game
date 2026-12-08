/**
 * 数据库：Node 22 内置的 node:sqlite（单文件 SQLite，不用装原生依赖）。
 * node:sqlite 还是实验特性，npm 脚本里用 --disable-warning 关掉了它的提示。
 * 它的 API 和 better-sqlite3 几乎一样，以后要换只需改 openDb。
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * 界面素材的固定「槽位」。key 和游戏前端 client/src/assets/index.js 里的导出名一一对应，
 * 前端拿到清单后按 key 覆盖本地默认资源。槽位是写死的：游戏代码只认这些名字。
 */
export const UI_SLOTS = {
  logo: { label: 'Logo', kind: 'image' },
  heroImg: { label: '首页右侧大图', kind: 'image' },
  landing: { label: '战场选择页背景', kind: 'image' },
  player01: { label: '玩家 1 头像', kind: 'image' },
  player02: { label: '玩家 2 头像', kind: 'image' },
  attack: { label: '攻击按钮图标', kind: 'image' },
  defense: { label: '防御按钮图标', kind: 'image' },
  alertIcon: { label: '游戏规则按钮图标', kind: 'image' },
  attackSound: { label: '攻击音效', kind: 'audio' },
  defenseSound: { label: '防御音效', kind: 'audio' },
  explosion: { label: '爆炸音效', kind: 'audio' },
};

/** 打开（没有就新建）dataDir/assets.db，并建好 cards、battlegrounds、ui_assets、ipfs_objects、avatars、card_faces 六张表 */
export const openDb = (dataDir) => {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'assets.db'));

  db.exec(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS cards (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT    NOT NULL,
      file        TEXT    NOT NULL,
      enabled     INTEGER NOT NULL DEFAULT 1,
      sort_order  INTEGER NOT NULL DEFAULT 0,
      created_at  TEXT    NOT NULL,
      updated_at  TEXT    NOT NULL
    );

    -- key 就是游戏前端存进 localStorage 的战场 id（比如 bg-astral），创建后不能改
    CREATE TABLE IF NOT EXISTS battlegrounds (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      key         TEXT    NOT NULL UNIQUE,
      name        TEXT    NOT NULL,
      file        TEXT    NOT NULL,
      enabled     INTEGER NOT NULL DEFAULT 1,
      sort_order  INTEGER NOT NULL DEFAULT 0,
      created_at  TEXT    NOT NULL,
      updated_at  TEXT    NOT NULL
    );

    -- 只存「被替换过」的槽位；没有记录的槽位，游戏前端用自己打包的默认资源
    CREATE TABLE IF NOT EXISTS ui_assets (
      key         TEXT    PRIMARY KEY,
      file        TEXT    NOT NULL,
      updated_at  TEXT    NOT NULL
    );

    -- 上传到 IPFS 的内容：链上卡种的卡面图片、元数据 JSON（链改造阶段 C）。
    -- CID 由内容算出，同样的内容只记一条。只增不删：链上卡种可能已经用了这个 CID，删了卡就没有图
    CREATE TABLE IF NOT EXISTS ipfs_objects (
      cid         TEXT    PRIMARY KEY,
      kind        TEXT    NOT NULL,
      mime        TEXT    NOT NULL,
      size        INTEGER NOT NULL,
      name        TEXT    NOT NULL,
      created_at  TEXT    NOT NULL
    );

    -- 玩家选的小人（前端美化 2.2，11-03）：按钱包地址（校验和格式）存一条。
    -- signed_at 是签名时间（毫秒），新的签名必须比它晚，免得别人拿以前的签名把选择改回去
    CREATE TABLE IF NOT EXISTS avatars (
      address     TEXT    PRIMARY KEY,
      avatar      TEXT    NOT NULL,
      signed_at   INTEGER NOT NULL,
      updated_at  TEXT    NOT NULL
    );

    -- 链上卡种的替换卡面（基础卡牌第 3 步，11-04）：卡种上链后元数据里的卡面换不了，后台给某个卡种传一张替换图，
    -- 游戏有替换图就用它。card_id 是卡牌合约 v2 里的卡种编号（从 1 开始）；没有记录的卡种照旧用链上元数据里的图
    CREATE TABLE IF NOT EXISTS card_faces (
      card_id     INTEGER PRIMARY KEY,
      file        TEXT    NOT NULL,
      updated_at  TEXT    NOT NULL
    );
  `);

  return db;
};

/** 当前时间的 ISO 字符串，写进 created_at / updated_at */
const now = () => new Date().toISOString();

/** 把数据库的一行转成接口返回的对象（字段改成驼峰，enabled 转成布尔）；没有这一行时返回 undefined */
const toItem = (row) => row && {
  id: row.id,
  ...(row.key !== undefined && { key: row.key }),
  name: row.name,
  file: row.file,
  enabled: row.enabled === 1,
  sortOrder: row.sort_order,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
};

/** cards 和 battlegrounds 结构几乎一样，共用一套增删改查 */
const collection = (db, table) => ({
  // 列出全部记录，按排序值、id 排列
  list: () => db.prepare(`SELECT * FROM ${table} ORDER BY sort_order, id`).all().map(toItem),
  // 按 id 取一条记录
  get: (id) => toItem(db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id)),
  // 修改一条记录：没传的字段保持原值，返回修改后的记录；记录不存在返回 null
  update: (id, { name, file, enabled, sortOrder }) => {
    const current = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
    if (!current) return null;

    db.prepare(`UPDATE ${table} SET name = ?, file = ?, enabled = ?, sort_order = ?, updated_at = ? WHERE id = ?`).run(
      name ?? current.name,
      file ?? current.file,
      enabled === undefined ? current.enabled : Number(enabled),
      sortOrder ?? current.sort_order,
      now(),
      id,
    );

    return toItem(db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id));
  },
  // 删除一条记录，返回是否真的删掉了
  remove: (id) => db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id).changes > 0,
  // 统计记录条数
  count: () => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n,
});

/** 把 ipfs_objects 的一行转成接口返回的对象（字段改成驼峰）；没有这一行时返回 undefined */
const toIpfsObject = (row) => row && {
  cid: row.cid,
  kind: row.kind,
  mime: row.mime,
  size: row.size,
  name: row.name,
  createdAt: row.created_at,
};

/**
 * 在数据库上包一层增删改查：cards、battlegrounds、ui（界面素材）、ipfs（IPFS 上的内容）、avatars（玩家选的小人）、
 * cardFaces（链上卡种的替换卡面）六组方法，以及文件引用计数
 */
export const createRepo = (db) => {
  const cards = collection(db, 'cards');
  const battlegrounds = collection(db, 'battlegrounds');

  // 新增一张卡牌，返回新记录
  cards.insert = ({ name, file, enabled = true, sortOrder = 0 }) => {
    const { lastInsertRowid } = db
      .prepare('INSERT INTO cards (name, file, enabled, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(name, file, Number(enabled), sortOrder, now(), now());

    return cards.get(Number(lastInsertRowid));
  };

  // 新增一个战场（带 key），返回新记录
  battlegrounds.insert = ({ key, name, file, enabled = true, sortOrder = 0 }) => {
    const { lastInsertRowid } = db
      .prepare('INSERT INTO battlegrounds (key, name, file, enabled, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(key, name, file, Number(enabled), sortOrder, now(), now());

    return battlegrounds.get(Number(lastInsertRowid));
  };

  // 判断战场 key 是否已经被占用
  battlegrounds.keyExists = (key) => !!db.prepare('SELECT 1 FROM battlegrounds WHERE key = ?').get(key);

  const ui = {
    // 列出全部替换过的槽位
    list: () => db.prepare('SELECT key, file, updated_at AS updatedAt FROM ui_assets').all().map((row) => ({ ...row })),
    // 取一个槽位的替换记录，没替换过返回 undefined
    get: (key) => {
      const row = db.prepare('SELECT key, file, updated_at AS updatedAt FROM ui_assets WHERE key = ?').get(key);
      return row && { ...row };
    },
    // 替换槽位的文件：没有记录就新增，有就更新
    set: (key, file) => db
      .prepare('INSERT INTO ui_assets (key, file, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET file = excluded.file, updated_at = excluded.updated_at')
      .run(key, file, now()),
    // 删掉槽位的替换记录（恢复默认），返回是否真的删掉了
    remove: (key) => db.prepare('DELETE FROM ui_assets WHERE key = ?').run(key).changes > 0,
  };

  const cardFaces = {
    // 列出全部替换卡面 [{ cardId, file, updatedAt }]，按卡种编号排
    list: () => db
      .prepare('SELECT card_id AS cardId, file, updated_at AS updatedAt FROM card_faces ORDER BY card_id')
      .all()
      .map((row) => ({ ...row })),
    // 取一个卡种的替换卡面，没有返回 undefined
    get: (cardId) => {
      const row = db
        .prepare('SELECT card_id AS cardId, file, updated_at AS updatedAt FROM card_faces WHERE card_id = ?')
        .get(cardId);

      return row && { ...row };
    },
    // 传 / 换一个卡种的替换卡面：没有记录就新增，有就更新
    set: (cardId, file) => db
      .prepare('INSERT INTO card_faces (card_id, file, updated_at) VALUES (?, ?, ?) ON CONFLICT(card_id) DO UPDATE SET file = excluded.file, updated_at = excluded.updated_at')
      .run(cardId, file, now()),
    // 删掉一个卡种的替换卡面，返回是否真的删掉了
    remove: (cardId) => db.prepare('DELETE FROM card_faces WHERE card_id = ?').run(cardId).changes > 0,
  };

  /** 同一个文件可能被多条记录引用（文件按内容哈希命名，相同图片只存一份），删文件前先数引用 */
  const fileRefCount = (file) => db.prepare(`
    SELECT (SELECT COUNT(*) FROM cards WHERE file = ?)
         + (SELECT COUNT(*) FROM battlegrounds WHERE file = ?)
         + (SELECT COUNT(*) FROM ui_assets WHERE file = ?)
         + (SELECT COUNT(*) FROM card_faces WHERE file = ?) AS n
  `).get(file, file, file, file).n;

  const ipfs = {
    // 记下一份上传到 IPFS 的内容。kind 是 image（卡面图片）或 metadata（元数据 JSON）；
    // name 只用来在后台列表里辨认（图片的原文件名、元数据里的卡种名称）。
    // 同样的 CID 已经记过就保留第一次的记录。返回 { item, created }，created 表示这次是不是新记的
    add: ({ cid, kind, mime, size, name }) => {
      const { changes } = db
        .prepare(
          'INSERT OR IGNORE INTO ipfs_objects (cid, kind, mime, size, name, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(cid, kind, mime, size, name, now());

      return { item: ipfs.get(cid), created: changes > 0 };
    },
    // 按 CID 取一条记录，没有返回 undefined
    get: (cid) => toIpfsObject(db.prepare('SELECT * FROM ipfs_objects WHERE cid = ?').get(cid)),
    // 列出全部记录，新的在前；kind 可选，只列某一类
    list: (kind) => (kind
      ? db.prepare('SELECT * FROM ipfs_objects WHERE kind = ? ORDER BY created_at DESC, cid').all(kind)
      : db.prepare('SELECT * FROM ipfs_objects ORDER BY created_at DESC, cid').all()
    ).map(toIpfsObject),
  };

  const avatars = {
    // 取一个地址存的小人 { address, avatar, signedAt, updatedAt }，没存过返回 undefined
    get: (address) => {
      const row = db
        .prepare(
          'SELECT address, avatar, signed_at AS signedAt, updated_at AS updatedAt FROM avatars WHERE address = ?',
        )
        .get(address);

      return row && { ...row };
    },
    // 存一个地址选的小人：没有记录就新增，有就更新
    set: ({ address, avatar, signedAt }) => db
      .prepare('INSERT INTO avatars (address, avatar, signed_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(address) DO UPDATE SET avatar = excluded.avatar, signed_at = excluded.signed_at, updated_at = excluded.updated_at')
      .run(address, avatar, signedAt, now()),
  };

  return { cards, battlegrounds, ui, ipfs, avatars, cardFaces, fileRefCount };
};

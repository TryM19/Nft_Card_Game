/**
 * 资源仓库：游戏里所有图片、音效都从这里取。
 *
 * - 默认值就是 assets/index.js 里打包进来的本地资源，和改造前完全一样。
 * - 启动时（main.jsx）调用 loadRemoteAssets() 读一次资源服务的清单 GET /api/manifest，
 *   读到了就用资源服务的；资源服务没开、超时或出错，就继续用本地资源，游戏照常运行。
 * - 资源服务地址来自环境变量 VITE_ASSET_API_URL（默认 http://localhost:4000）；
 *   设成空字符串就完全不连资源服务。
 * - 基础卡牌第 6 步（11-04）：清单里的 cardFaces（卡种编号 → 替换卡面地址）也记下来，
 *   cardFaceOf 提供后台替换图，游戏视图再按卡种选择内置插画或元数据图。
 */
import * as local from './index';

export const ASSET_API_URL = (import.meta.env.VITE_ASSET_API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');

// 界面素材槽位：key 和资源服务的 UI_SLOTS 一一对应。
// landing（战场选择页背景）本地是 Tailwind 的 bg-landing 类，所以默认是 null，表示「沿用类名」
const LOCAL_UI = {
  logo: local.logo,
  heroImg: local.heroImg,
  landing: null,
  player01: local.player01,
  player02: local.player02,
  attack: local.attack,
  defense: local.defense,
  alertIcon: local.alertIcon,
  attackSound: local.attackSound,
  defenseSound: local.defenseSound,
  explosion: local.explosion,
};

// 原来写在 components/Card.jsx 顶部的随机卡面逻辑，公式原样搬过来（包括「最后一张抽不到」这个老行为）
const pickCardImages = (cards) => {
  // 从卡面列表里随机挑一张
  const generateRandomCardImage = () => cards[Math.floor(Math.random() * (cards.length - 1))];
  return { img1: generateRandomCardImage(), img2: generateRandomCardImage() };
};

let state = {
  source: 'local', // 'local' | 'remote'
  cards: local.allCards, // 卡面图片 URL 数组
  battlegrounds: local.battlegrounds, // [{ id: 'bg-xxx', name, image }]
  ui: LOCAL_UI,
  cardImages: pickCardImages(local.allCards), // 本次页面加载双方的卡面，只随机一次
  cardFaces: {}, // 链上卡种的替换卡面：卡种编号 → 图片地址（资源服务后台传的）
};

/** 取当前使用的资源（卡面、战场、界面素材、本局卡面），组件渲染时调用 */
export const getAssets = () => state;

/** 返回指定卡种的后台替换图地址，没有配置时返回 null。 */
export const cardFaceOf = (cardId) => (cardId === undefined || cardId === null ? null : state.cardFaces[cardId]
  ?? null);

/** 读资源服务清单。永远不会抛错：失败就保留本地资源 */
export const loadRemoteAssets = async (timeoutMs = 3000) => {
  if (!ASSET_API_URL) return state;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${ASSET_API_URL}/api/manifest`, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const manifest = await res.json();

    // 后台把卡牌或战场全部停用 / 删光时，退回本地资源，保证游戏还能玩
    const cards = manifest.cards?.length ? manifest.cards.map((card) => card.image) : local.allCards;

    state = {
      source: 'remote',
      cards,
      battlegrounds: manifest.battlegrounds?.length ? manifest.battlegrounds : local.battlegrounds,
      ui: { ...LOCAL_UI, ...manifest.ui },
      cardImages: pickCardImages(cards),
      cardFaces: manifest.cardFaces ?? {},
    };
  } catch (error) {
    console.warn(`资源服务（${ASSET_API_URL}）不可用，改用游戏内置资源：`, error.message);
  } finally {
    clearTimeout(timer);
  }

  return state;
};

/**
 * 战场 id（比如 localStorage 里存的 bg-astral）→ 背景图。
 * 依次找：资源服务的战场 → 本地战场 → 默认的 Astral。后台删掉了玩家选过的战场时也不会黑屏。
 */
export const getBattlegroundImage = (id) => (
  state.battlegrounds.find((ground) => ground.id === id)?.image
  ?? local.battlegrounds.find((ground) => ground.id === id)?.image
  ?? local.astral
);

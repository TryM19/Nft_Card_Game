// 两个开发入口共用同一套卡种编号和文件名。缺少某张候选时留空，可继续查看其余卡牌。
const originals = import.meta.glob('../../art-src/card-*-v1.png', { eager: true, as: 'url' });
const windows = import.meta.glob('../../art-src/card-windows/card-*-battle.webp', { eager: true, as: 'url' });

/** 按卡种关联完整竖图和为棋盘拱窗单独取景的横图。 */
const candidate = (id, name, slug) => ({
  id,
  name,
  originalUrl: originals[`../../art-src/card-${slug}-v1.png`],
  battleUrl: windows[`../../art-src/card-windows/card-${slug}-battle.webp`],
});

export const CARD_ART_CANDIDATES = [
  candidate(1, '火人', 'fire-person'),
  candidate(2, '熔炼金水', 'molten-metal'),
  candidate(3, '枝叶剑', 'leaf-sword'),
  candidate(4, '水牢', 'water-prison'),
  candidate(5, '星火', 'spark'),
  candidate(6, '黄土', 'earth'),
];

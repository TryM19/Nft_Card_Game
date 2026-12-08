/**
 * 小人目录（前端美化第 2 步，10-29）：每款小人的编号、名字、一句介绍、主色，以及小人能做的动作。
 * 编号会存进资源服务（玩家选了哪款），以后改名字没关系，编号不要改。
 * 这个文件不依赖 three.js，页面上的文字、按钮可以直接用。
 */

// 四款原创小人
export const AVATARS = [
  { id: 'ember', name: '焰灵', description: '小狻猊抬起一只爪，尾尖的松果还烧得通红。', color: '#ff7a3d' },
  { id: 'bubble', name: '泡泡', description: '小水獭捧着一颗水珠，鼻尖几乎要碰到它。', color: '#71c8c5' },
  { id: 'pebble', name: '石灵', description: '石檐下亮着两点玉光。它歪身听水，背上的小松也轻轻一晃。', color: '#9eae80' },
  { id: 'starfox', name: '星狐', description: '小狐闻声回眸，一弯彗尾还悬在耳边。', color: '#a49ad7' },
];

export const DEFAULT_AVATAR = AVATARS[0].id;

// 展示台提供的动作。战斗的攻击完成回调由 Avatar 独立计时。
export const AVATAR_ACTIONS = [
  { id: 'idle', name: '待机' },
  { id: 'walk', name: '走路' },
  { id: 'hit', name: '受击' },
  { id: 'win', name: '胜利' },
  { id: 'lose', name: '失败' },
];

/** 按编号找小人；找不到（比如以后删了某款）就返回第一款 */
export const avatarById = (id) => AVATARS.find((avatar) => avatar.id === id) ?? AVATARS[0];

/** 还没选过小人的玩家：按钱包地址算一款，同一个地址每次都一样，双方看到的也一样 */
export const fallbackAvatarFor = (address = '') => {
  let hash = 0;
  for (const char of address.toLowerCase()) hash = (hash * 31 + char.charCodeAt(0)) % 1000003;
  return AVATARS[hash % AVATARS.length].id;
};

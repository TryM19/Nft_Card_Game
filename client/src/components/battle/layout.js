/**
 * 3D 战场的布局（前端美化第 3 步，10-30）：场地、法阵里的落牌位置、手牌、出牌区、小人能走的范围，都在这里定。
 * 坐标：y 朝上，小人身高大约 1.2。我这边在 +z（画面下方），对手在 -z（画面上方）。
 * 对手的东西按「他自己那边的坐标」算好，再转 180°（x、z 取反）画到对面——同步来的小人位置也这样转。
 * 这个文件不依赖 three.js，页面和 3D 场景都能用。
 */

// 卡牌大小：和卡面图片一样 260:335
export const CARD_WIDTH = 0.7;
export const CARD_HEIGHT = (CARD_WIDTH * 335) / 260;

// 场地：一块圆台
export const ARENA_RADIUS = 6.6;

// 出的牌摆在法阵里（10-31 用户：中间的桌子不要了，牌直接摆在五芒星法阵里）：
// 3 个落牌位置的 x、我这半的 z（对面那半 x、z 都取反），牌平躺的高度（法阵纹样在 0.014 ~ 0.018，牌要在它上面）。
// 10-31 第二次（用户：打出的牌可以随意分开一点）：落牌位置的间距 1.3 → 1.55，甩出去时不容易叠在一起
export const CIRCLE_SLOT_X = [-1.55, 0, 1.55];
export const CIRCLE_SLOT_Z = 0.95;
export const CIRCLE_CARD_Y = 0.035;
export const MAX_CIRCLE_CARDS = CIRCLE_SLOT_X.length;

// 出牌区（10-30 改）：战场正中一个五芒星法阵（半径）；小人拿着牌走进法阵，就把牌放进法阵里
export const MAGIC_RADIUS = 2.85;

// 废弃区（10-31 用户：左边是双方的 HP、Mana，右边做已用完卡牌的废弃摆放区）。原生值用完的牌从手牌里拿出来，牌面朝上叠成一摞。
// 10-31 第三次（用户：电脑上直接在战场右下方摆；对手的放右上方）：我那摞在战场右下方（我的扇形右端上面），
// 对手那摞在右上方（他的扇形右端下面），和左边上下两个 HP 栏对称。
// x、z 是我那摞的中心（对手那摞 z 取反、x 不变，两摞都在画面右边）；halfWidth、halfDepth 是一摞的框的半宽、半深；step 是叠牌时每张前后错开多少
export const DISCARD = { x: 3.55, z: 3.0, halfWidth: 0.6, halfDepth: 0.8, step: 0.05 };

// 镜头取景要包进去的废弃区外角（两摞框靠右的四个角，10-31 第三次）：横屏几乎不用拉远；竖屏只有电脑上包进去
export const DISCARD_POINTS = [1, -1].flatMap((sign) => [
  [DISCARD.x + DISCARD.halfWidth, 0, sign * (DISCARD.z - DISCARD.halfDepth)],
  [DISCARD.x + DISCARD.halfWidth, 0, sign * (DISCARD.z + DISCARD.halfDepth)],
]);

// 废弃区展开（10-31 第四次，用户：指针移到废弃牌上时无规则散开、能看到卡牌上的内容，不要另外的说明框）：
// 牌飞到镜头前、面朝镜头放大，按屏幕像素排（见 spreadSlots）。col：一行里相邻两张错开牌宽的几成（其余叠在一起）；
// row：两行时上下错开牌高的几成；maxHeight：牌最高占能用高度的几成；jitterX、jitterY：随手错开牌宽、牌高的几成；spin：最多歪多少（弧度）
export const SPREAD = { col: 0.72, row: 0.8, maxHeight: 0.55, jitterX: 0.1, jitterY: 0.07, spin: 0.18 };
const CARD_ASPECT = 260 / 335; // 牌的宽高比

// 手牌（10-30 改）：8 张牌排成扇形，扇心在画面外面，牌面朝着牌的主人。
// 我的扇形在画面下沿，整个扇面正对镜头（从竖直往后仰 45°）；对手的在对面，牌面朝着他，我看到的是牌背
// 每一边：tilt 扇面从竖直往后仰的角度，center 正中那张牌的中心，radius 扇形半径，spread 相邻两张牌之间的角度（弧度），scale 牌放大多少。
// 10-30 第三版（用户：卡牌放大一些）：我的牌放大到 1.55 倍、对手的 1.15 倍，扇形跟着加大
export const MY_HAND = { tilt: Math.PI / 4, center: { y: 1.05, z: 5.25 }, radius: 6.6, spread: 0.13, scale: 1.55 };
// 竖屏（手机、平板竖着拿）时宽度最紧：扇形收紧一点（牌叠得多一些），整个场地就能放得更大
export const MY_HAND_COMPACT = { ...MY_HAND, spread: 0.085 };
export const THEIR_HAND = { tilt: 0.3, center: { y: 1.1, z: -5.0 }, radius: 5.4, spread: 0.12, scale: 1.15 };
// 小人要去拿某张牌时（10-30 用户：选中的牌要高出其他牌、其他牌散开）：两边的牌各往外让开多少（相邻角度的倍数）
export const SELECT_GAP = 0.7;

// 镜头要放进画面的内容（10-30 第三版：只按双方手牌和法阵取景，不按整个圆台，场地放得更大）：
// target 是镜头对着的点（法阵中心）；points 是内容最外面的几个点 [x, y, z]，镜头保证它们都在画面里——
// 我的扇形最下沿（离镜头近，透视放大后伸得最远）、被选中抬高的那张的上沿、对手扇形的上沿、法阵左右两边
export const CONTENT = {
  target: { y: 0.45, z: 0.2 },
  points: [
    [0, 0.45, 5.85], [-3.7, -0.3, 6.6], [3.7, -0.3, 6.6],
    [0, 2.35, 4.7],
    [0, 1.75, -4.9], [-2.9, 1.05, -5.1], [2.9, 1.05, -5.1],
    [-3.0, 0, 0], [3.0, 0, 0],
  ],
};

// 竖屏时（扇形收紧）我的扇形左右两边往里收
export const CONTENT_COMPACT = {
  ...CONTENT,
  points: CONTENT.points.map(([x, y, z]) => (z > 5 && x !== 0 ? [Math.sign(x) * 2.6, y + 0.2, z - 0.25] : [x, y, z])),
};

// 小人能走的范围（我这半边，法阵里落牌位置的前面到手牌前面）、开局站的位置、走路速度（每秒）。
// 10-31 去掉桌子后，minZ 从 1.4 改到 1.75：别踩到摆在地上的牌。
// 10-31 第三次：左右 ±4.6 → ±2.85，别走到右下方的废弃区上；左右对称，因为对手的小人是转 180° 画过来的，他的左边是我的右边
// 11-05（用户：电脑上能走的地方只有手机屏幕那么大，要自适应、整个屏幕都能走）：能走的范围改成按镜头算的「画面里看得见的那片地面」
// （BattleScene.jsx 的 walkRegionFor，见下面的 clampToWalkArea）。这块长方形只剩两个用处：镜头还没算出范围时先用它；
// 去拿手牌时站在 maxZ 前面一点（pickSpot）
export const WALK_AREA = { minX: -2.85, maxX: 2.85, minZ: 1.75, maxZ: 3.05 };
export const START_SPOT = { x: 0, z: 3.0 };
export const WALK_SPEED = 3.4;

// 小人坐标的绝对值最多多少（11-05）：资源服务的走动中转只转发绝对值不超过 20 的坐标（asset-server/src/battleRelay.js 的 COORD_LIMIT），
// 有的画面（比如 1024 × 768，镜头拉得很远）看得见的地面会超出这个数，超出的地方不让走
export const WALK_LIMIT = 19;

/**
 * 扇形里每张牌的角度（弧度，0 = 正中，往右为正）：inHand 是还在手里的牌（序号从小到大），按张数重新排开、居中，
 * 拿走的、放上桌的牌不占位置；selected 是小人正要去拿的那张：它两边的牌往外让开，它自己抬高（raised）。
 * 返回 Map<序号, { angle, raised }>；hand 是哪一边的扇形
 */
export const fanLayout = (inHand, selected = null, hand = MY_HAND) => {
  const layout = new Map();
  const at = inHand.indexOf(selected);

  inHand.forEach((index, k) => {
    let angle = (k - (inHand.length - 1) / 2) * hand.spread;
    if (at >= 0 && k !== at) angle += (k < at ? -1 : 1) * hand.spread * SELECT_GAP;
    layout.set(index, { angle, raised: k === at });
  });

  return layout;
};

/** 去拿扇形里角度为 angle 的那张手牌时站的位置：那张牌的正上方（画面上看），扇形外沿再往里一点 */
export const pickSpot = (angle) => ({ x: MY_HAND.radius * Math.sin(angle), z: WALK_AREA.maxZ - 0.05 });

/** 把 value 限制在 [min, max] 里 */
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * 把一个点限制在小人能走的范围里。
 * region（11-05 加）是镜头算出来的「画面里看得见的那片地面」（BattleScene.jsx 的 walkRegionFor）：画面上的一条横线落在地面上，
 * 前后位置是一样的，所以这片地面是个梯形——前后在 far（画面上方，离镜头远，是负数）~ near（画面下方）之间；
 * 左右两条边是斜线，边上的 x = x0 + slope × z（远处宽、近处窄）。
 * 先限制前后，再按限制以后的前后位置算出两条边的 x、限制左右；坐标的绝对值都不超过 WALK_LIMIT。
 * 没传 region（镜头还没算出来、画面太小算不出来）就和原来一样，用那块长方形 WALK_AREA
 */
export const clampToWalkArea = ({ x, z }, region = null) => {
  if (!region) {
    return {
      x: clamp(x, WALK_AREA.minX, WALK_AREA.maxX),
      z: clamp(z, WALK_AREA.minZ, WALK_AREA.maxZ),
    };
  }

  const limitedZ = clamp(z, Math.max(region.far, -WALK_LIMIT), Math.min(region.near, WALK_LIMIT));
  const minX = Math.max(region.left.x0 + region.left.slope * limitedZ, -WALK_LIMIT);
  const maxX = Math.min(region.right.x0 + region.right.slope * limitedZ, WALK_LIMIT);

  return { x: clamp(x, minX, maxX), z: limitedZ };
};

/** 点在不在出牌区（法阵）里 */
export const inPlayZone = ({ x, z }) => x * x + z * z <= MAGIC_RADIUS * MAGIC_RADIUS;

/** 左键点法阵时小人要走去的点：法阵里、落牌位置前面，离点的 x 最近的地方（10-31 去掉桌子后 z 从 1.85 改到 2.1） */
export const deliverSpot = (x) => ({ x: clamp(x, -1.7, 1.7), z: 2.1 });

/**
 * 一个整数种子 → 4 个固定的 0 ~ 1 随机数（同一个种子每次都算出一样的数）：用整数哈希一步步搅乱。
 * 10-31 第二次从 cards.jsx 的 tossRandoms 里拆出来，第四次挪到这里：甩牌、废弃区、废弃区展开都用
 */
export const seededRandoms = (seed) => {
  let h = seed;

  return [0, 1, 2, 3].map(() => {
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  });
};

/**
 * 废弃区展开时每张牌在屏幕上的位置和大小（10-31 第四次）：牌飞到镜头前、面朝镜头，从那摞旁边往左摊开——
 * 我那摞往左上、对手那摞往左下；超过 4 张排两行（一列两张，最靠那摞的一列先放）；牌和牌叠一部分，每张随手错开、歪一点。
 * 牌按能用的地方（画面减掉上下信息栏、左右留的地方）尽量放大，最高占能用高度的 55%。
 * side：哪一方；indexes：这一方废弃区里的牌（按 rank 排的序号，随机数按序号算，别的牌进来时它不变）；
 * view：{ width, height, insets }（画面像素大小、界面挡住的地方）；pile：那摞在屏幕上的位置（NDC，-1 ~ 1）。
 * 返回 { heightPx 牌在屏幕上多高（像素）, cards: [{ ndcX, ndcY, spin }]（按 rank）, box 整片加上那摞的范围（NDC，给指针判断用） }
 */
export const spreadSlots = (side, indexes, view, pile) => {
  const { width, height, insets } = view;
  const { top = 0, bottom = 0, side: margin = 0 } = insets ?? {};
  const count = indexes.length;
  const rows = count > 4 ? 2 : 1;
  const cols = Math.ceil(count / rows);

  // 牌多高：按能用的高度、宽度两头算，取小的
  const areaW = width - margin * 2;
  const areaH = height - top - bottom;
  const byHeight = Math.min(areaH * SPREAD.maxHeight, (areaH * 0.95) / (1 + SPREAD.row * (rows - 1)));
  const byWidth = (areaW * 0.95) / ((1 + SPREAD.col * (cols - 1)) * CARD_ASPECT);
  const cardH = Math.min(byHeight, byWidth);
  const cardW = cardH * CARD_ASPECT;
  const spanW = cardW * (1 + SPREAD.col * (cols - 1));
  const spanH = cardH * (1 + SPREAD.row * (rows - 1));

  // 整片贴着那摞：右边对齐那摞，往左摊；我那摞往上摊，对手那摞往下摊；出界就推回来（像素，y 往下为正）
  const pileX = ((pile.x + 1) / 2) * width;
  const pileY = ((1 - pile.y) / 2) * height;
  const mine = side !== 'them';
  const right = clamp(pileX + cardW / 2, margin + spanW, width - margin);

  const spanTop = mine
    ? clamp(pileY + cardH / 2 - spanH, top, height - bottom - spanH)
    : clamp(pileY - cardH / 2, top, height - bottom - spanH);

  // 每张：第 floor(rank / rows) 列（从右往左）、第 rank % rows 行（从靠那摞的一边数），再随手错开、歪一点
  const cards = indexes.map((index, rank) => {
    const col = Math.floor(rank / rows);
    const row = rank % rows;
    const [shiftX, shiftY, turn] = seededRandoms(-(100 + (mine ? 0 : 8) + index + 1));

    const rowY = mine
      ? spanTop + spanH - cardH / 2 - row * SPREAD.row * cardH
      : spanTop + cardH / 2 + row * SPREAD.row * cardH;

    const x = right - cardW / 2 - col * SPREAD.col * cardW + (shiftX * 2 - 1) * SPREAD.jitterX * cardW;
    const y = rowY + (shiftY * 2 - 1) * SPREAD.jitterY * cardH;
    return { ndcX: (x / width) * 2 - 1, ndcY: 1 - (y / height) * 2, spin: (turn * 2 - 1) * SPREAD.spin };
  });

  // 给指针判断用的范围：整片加上那摞的位置，四周多留 12 像素
  const box = {
    left: Math.min(right - spanW, pileX) - 12,
    right: Math.max(right, pileX) + 12,
    top: Math.min(spanTop, pileY) - 12,
    bottom: Math.max(spanTop + spanH, pileY) + 12,
  };

  return {
    heightPx: cardH,
    cards,
    box: {
      left: (box.left / width) * 2 - 1,
      right: (box.right / width) * 2 - 1,
      top: 1 - (box.top / height) * 2,
      bottom: 1 - (box.bottom / height) * 2,
    },
  };
};

/** 对方那边的坐标转 180° 画到我这边（对手开局站的位置、同步来的小人位置都用它） */
export const mirror = ({ x, z }) => ({ x: -x, z: -z });

/**
 * 对战页界面怎么排（UI 重构 3.2，2026-11-10，docs/UI重构-进度.md）：按窗口的宽高算出界面的大小、两边栏的宽度、
 * 3D 战场要给界面让出多少（镜头取景）、小人能走的范围要避开多少、放大的卡牌说明放在哪。
 * 原来这些写在对战页（page/Battle.jsx）里；布局换成仙山那一版以后挪到这里，对战页和开发用的预览页共用。
 *
 * 仙山那一版的布局（用户 11-09 选的）：左上、右上是双方的血量玉璧和名字，顶部正中是回合轴，
 * 右边一栏是出牌面板，最下面是「本回合不出牌」、法力珠、主按钮；左边一栏是「战报 / 五行 / 规则」三个挂牌和它们打开的内容。
 * 窄屏（手机、平板竖屏）和很矮的屏（手机横屏）：上面一排是双方的小玉璧和小回合轴，面板收成底部抽屉。
 * 这个文件不依赖 React 和 three.js。
 */

/** 把 value 限制在 [min, max] 里 */
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * 按窗口大小排界面。返回：
 *   wide：是不是宽屏（≥ 1024）；short：是不是很矮（< 520，手机横屏）；compact：用不用紧凑的排法（窄屏或很矮）
 *   em：界面的基准字号（像素）。界面里的尺寸都用 em 写，窗口大界面跟着大，13.5 ~ 17 像素
 *   column：左右两栏的宽（像素）；margin：界面离窗口边多远
 *   insets：{ top, bottom, side } 3D 战场的镜头要让出的地方（上下各多少像素，左右各留多少）
 *   walkInsets：{ top, bottom, left, right } 小人能走的范围要避开的界面
 */
export const hudLayout = (width, height) => {
  const wide = width >= 1024;
  const short = height < 520;
  const compact = !wide || short;
  const em = clamp(Math.min(width * 0.01, height * 0.0165), 13.5, 17);
  const column = Math.round(em * 23);
  const margin = Math.round(em * 1.25);

  // 宽屏：上面让出回合轴和它下面那行小字，下面手牌一直排到窗口底；左右各留一栏的宽（两边一样多，战场还在正中）
  let insets = {
    top: Math.round(em * 8.7),
    bottom: Math.round(em * 0.9),
    side: column + margin + Math.round(em * 1.1),
  };

  // 窄屏：上面一排放双方的小玉璧和小回合轴，窄到放不下一排（不到 560）就把回合轴换到第二行；下面留出抽屉的按钮
  if (!wide) {
    insets = {
      top: Math.round(em * (width < 560 ? 10.6 : 5.6)),
      bottom: 76,
      side: 8,
    };
  }

  // 很矮的屏（手机横屏）：上面只留一排小的，场地放在中间
  if (short) {
    insets = {
      top: Math.round(em * 4.6),
      bottom: 8,
      side: Math.round(Math.min(220, width * 0.2)),
    };
  }

  // 小人能走的范围（11-05，用户：整个屏幕都能走）：上下和镜头取景一样避开界面；宽屏右边避开出牌面板那一栏，别的走到画面边上
  const walkInsets = {
    top: insets.top,
    bottom: insets.bottom,
    left: 8,
    right: compact ? 8 : insets.side,
  };

  return {
    wide,
    short,
    compact,
    em,
    column,
    margin,
    insets,
    walkInsets,
  };
};

/**
 * 放大的卡牌说明（components/battle/CardDetail）放在哪。layout 是 hudLayout 算出来的；
 * side 是指着的牌是谁的（'me' / 'them'，没有就不传）。
 *   宽屏：左下角（左边一栏的宽，原来在左边上下居中，现在那里是挂牌和战报）
 *   很矮的屏：左边上下居中；窄屏：上面一排下面，指着对手的牌（在画面上半）时放到下面一排上面，免得挡住
 */
export const detailStyleOf = (layout, side) => {
  const { compact, short, column, margin, insets } = layout;

  if (!compact) return { left: margin, bottom: margin, width: column };
  if (short) return { left: 8, top: '50%', transform: 'translateY(-50%)', width: Math.max(160, insets.side - 16) };

  const width = 'min(92vw, 420px)';
  if (side === 'them') return { left: '50%', bottom: insets.bottom, transform: 'translateX(-50%)', width };
  return { left: '50%', top: insets.top, transform: 'translateX(-50%)', width };
};

/**
 * 3D 卡牌用的贴图（前端美化第 3 步，10-30），全部在 canvas 上画：
 *   - 卡面：卡面图片、名字、剩下的原生值、技能剩余次数；原生值用完的蒙灰写「已用完」。
 *     10-31（用户：卡面上加技能介绍）：图片区缩小，每个技能多写每次几 Mana 和按字换行的介绍
 *   - 卡背、「已盖牌」蒙层、对手手牌头上的小标签（10-31 去掉桌子后，桌上格子用的虚线框也去掉了）
 *   - 废弃区地上的框（10-31 第二次，用户：右边做一个已用完卡牌的废弃摆放区；第三次改成每方一个）
 * 仙山基础卡的拱窗使用随游戏打包的横图，后台替换图优先，其余卡读取元数据里的图片。
 * 11-11（UI 重构 3.3，docs/UI重构-进度.md）：样子换成仙山那一版的「玉框黑漆」（用户 11-09 选的草图）——
 *   - 卡框：羊脂玉外框、黑漆内芯、内芯边上一道金线；最外面一圈细线是我方 / 对方的标记色
 *   - 卡面：上面是拱形窗里的卡面图片；左上角一粒青玉珠写「每次几 Mana」（第一个技能），右上角是属性圆牌；
 *     中间卡名，下面技能和介绍；左下朱砂色圆牌是剩下的原生值，右下墨色圆牌是第一个技能剩几次
 *   - 牌背：黑漆底细金菱格，中间的徽记换成五行阵（金色五边形是相生、里面的五角星是相克、五个点是五行的颜色）
 *   - 「已盖牌」蒙层、对手手牌的小标签、废弃区的框都换成黑漆、金线、我方青玉 / 对方朱砂
 *   颜色不写死：跟着这局的场景（setCardScene，BattleScene 在画战场之前调），整页共用的贴图每个场景各画一份。
 *   小人头上飘的数字（createNumberTexture）的颜色没动，留到 3.4。（11-12 做 3.4 时改了，也跟着场景）
 */
import * as THREE from 'three';

import { elementTone } from './hud/theme';
import { sceneOf } from './scenes';
import { gameCardArtUrl } from '../../assets/cardArt';
import { loadImageUrl } from '../CardFace';

// 卡面画布大小：和卡面图片一样 260:335，放大 1.6 倍画得清楚些
const W = 416;
const H = 536;
// 字体和界面一样：卡名、数字用宋体一路的，小字用黑体（都是系统里有的）
const DISPLAY = '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STZhongsong", "SimSun", serif';
const TEXT = '"Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif';

// 卡面的排版（11-11 改成玉框黑漆）：art 图片那扇窗、arch 窗上面两个角的圆弧；名字、第一个技能那一行的基线；
// 技能那一行到介绍第一行的距离、介绍的行距、两个技能之间多空出来的距离；文字离左右边多远；
// bead 左上角那粒珠子的半径；disc 属性圆牌和下面两个圆牌的半径；cornerX / topY / bottomY 四个角上圆牌的圆心
const FACE = {
  art: { x: 34, y: 34, w: W - 68, h: 212 },
  arch: 92,
  nameY: 290,
  skillY: 326,
  skillGap: 26,
  introLine: 22,
  skillSpace: 8,
  textX: 36,
  bead: 34,
  disc: 30,
  cornerX: 52,
  topY: 54,
  bottomY: H - 52,
};

// 唤出卡中原画时只采样插画窗，避开下半面的技能文字；UV 原点在左下。
export const FACE_ART_UV = [
  FACE.art.x / W, 1 - (FACE.art.y + FACE.art.h) / H, FACE.art.w / W, FACE.art.h / H,
];

// 现在按哪个场景画（11-11）：卡牌的颜色跟着场景走，BattleScene 在画战场之前用 setCardScene 告诉这里
let scene = sceneOf();

/** 换场景：之后画的卡面、牌背、标签、废弃区的框都用这个场景的颜色 */
export const setCardScene = (next) => {
  scene = next ?? sceneOf();
};

/** 3D 里卡牌周围要用的两个颜色（cards.jsx 用）：鼠标指着的牌的描边、对手那叠扣着的牌底下的光 */
export const cardColors = () => ({ outline: scene.ui.goldHi, glow: scene.colors.them });

const images = new Map(); // 图片地址 → Promise<HTMLImageElement>

/** 读一张图片（允许跨域，才能画进 canvas 当贴图）；同一个地址只读一次，失败的下次重试 */
const loadImage = (url) => {
  if (!images.has(url)) {
    const promise = new Promise((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error(`卡面图片读不到：${url}`));
      image.src = url;
    });

    promise.catch(() => images.delete(url));
    images.set(url, promise);
  }

  return images.get(url);
};

/** 新建一张画布和它的贴图（sRGB 颜色、各向异性过滤，斜着看也清楚） */
const newCanvasTexture = (width, height) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return { ctx: canvas.getContext('2d'), texture };
};

const shared = {}; // 整个页面共用的贴图：「场景:名字」→ 贴图

/**
 * 每个场景各画一次、整个页面共用的贴图。name：贴图的名字；width / height：画布大小；draw(ctx)：怎么画
 */
const sharedTexture = (name, width, height, draw) => {
  const key = `${scene.id}:${name}`;

  if (!shared[key]) {
    const { ctx, texture } = newCanvasTexture(width, height);
    draw(ctx);
    shared[key] = texture;
  }

  return shared[key];
};

/** 描一个圆角矩形路径（之后 fill / stroke / clip） */
const roundRect = (ctx, x, y, width, height, radius) => {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
};

/** 十六进制颜色（#RRGGBB）加上透明度 → rgba(...) */
const withAlpha = (hex, alpha) => {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

/**
 * 把 text 拆成几行，每行不超过 maxWidth 像素（10-31）：中文没有空格，按字换行，遇到换行符也换行；
 * 超过 maxLines 行的，只留前 maxLines 行，最后一行末尾换成省略号。量宽度用 ctx 现在的字体，要先设好 ctx.font
 */
const wrapLines = (ctx, text, maxWidth, maxLines) => {
  const lines = [];
  let line = '';

  for (const char of text) {
    if (char === '\n') {
      lines.push(line);
      line = '';
    } else if (line && ctx.measureText(line + char).width > maxWidth) {
      lines.push(line);
      line = char;
    } else {
      line += char;
    }
  }

  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;

  // 写不下：最后一行去掉几个字，接上省略号
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];

  while (last && ctx.measureText(`${last}…`).width > maxWidth) {
    last = last.slice(0, -1);
  }

  kept[maxLines - 1] = `${last}…`;
  return kept;
};

/**
 * 玉框黑漆的卡框（卡面、牌背共用，11-11）：羊脂玉外框（左上亮、右下暗）、黑漆内芯、内芯边上一道金线。
 * accent：最外面那圈细线的颜色（我方 / 对方的标记色）；不给就用一道暗线
 */
const drawFrame = (ctx, accent) => {
  const { ui } = scene;
  ctx.clearRect(0, 0, W, H);

  // 羊脂玉外框
  const jade = ctx.createLinearGradient(0, 0, W, H);
  jade.addColorStop(0, '#ffffff');
  jade.addColorStop(0.35, ui.suet);
  jade.addColorStop(1, ui.suetDeep);
  roundRect(ctx, 4, 4, W - 8, H - 8, 28);
  ctx.fillStyle = jade;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = accent ?? withAlpha(ui.ink, 0.6);
  ctx.stroke();

  // 黑漆内芯：上面一点漆光，边上一道金线
  const core = ctx.createLinearGradient(0, 0, 0, H);
  core.addColorStop(0, ui.lacquerHi);
  core.addColorStop(0.25, ui.lacquer);
  core.addColorStop(1, ui.lacquerDeep);
  roundRect(ctx, 20, 20, W - 40, H - 40, 17);
  ctx.fillStyle = core;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = ui.gold;
  ctx.stroke();
};

/**
 * 一个带金圈的小圆牌，中间一个字或数字。x、y：圆心；radius：半径；fill：底色（可以是渐变）；
 * ink：字色；text：写什么；size：字号
 */
const drawDisc = (ctx, { x, y, radius, fill, ink, text, size }) => {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = scene.ui.gold;
  ctx.stroke();

  ctx.fillStyle = ink;
  ctx.font = `900 ${size}px ${DISPLAY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(text), x, y + size * 0.06, radius * 1.7);
  ctx.textBaseline = 'alphabetic';
};

/** 一粒玉珠的颜色（左上亮、右下暗的径向渐变），圆心 (x, y)、半径 radius */
const jadeBead = (ctx, x, y, radius) => {
  const { ui } = scene;
  const bead = ctx.createRadialGradient(x - radius * 0.3, y - radius * 0.35, radius * 0.1, x, y, radius);
  bead.addColorStop(0, ui.jadeHi);
  bead.addColorStop(0.5, ui.jade);
  bead.addColorStop(1, ui.jadeDeep);
  return bead;
};

/** 卡面图片那扇拱形的窗（上面圆、下面方）的路径 */
const archPath = (ctx) => {
  const { x, y, w, h } = FACE.art;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, [FACE.arch, FACE.arch, 10, 10]);
};

/**
 * 画一张卡面。info：{ name 卡名, image 卡面图片（可以没有）, pointsLeft 剩下的原生值, nativePoints 原生值,
 * skills: [{ name, left, total, manaCost, intro }] 技能、剩余次数、每次几 Mana、介绍（10-31 加后两样）, accent 我方 / 对方的标记色,
 * element 属性名（11-02 加，没有属性名就不画属性圆牌）。elementColor 11-11 起不用了：属性圆牌按场景的五行颜色画 }
 */
const drawFace = (ctx, info) => {
  const { ui } = scene;
  const { art } = FACE;
  drawFrame(ctx, info.accent);

  // 卡面图片：铺满拱形的窗，多出来的裁掉；没有图片时按属性的颜色铺一块底
  ctx.save();
  archPath(ctx);
  ctx.clip();

  if (info.image) {
    const scale = Math.max(art.w / info.image.width, art.h / info.image.height);
    const width = info.image.width * scale;
    const height = info.image.height * scale;
    ctx.drawImage(info.image, art.x + (art.w - width) / 2, art.y + (art.h - height) / 2, width, height);
  } else {
    const wash = ctx.createLinearGradient(art.x, art.y, art.x + art.w, art.y + art.h);
    wash.addColorStop(0, elementTone(scene, info.element).fill);
    wash.addColorStop(1, ui.lacquerDeep);
    ctx.fillStyle = wash;
    ctx.fillRect(art.x, art.y, art.w, art.h);
  }

  ctx.restore();
  archPath(ctx);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = ui.gold;
  ctx.stroke();

  // 左上角：青玉珠上写第一个技能每次几 Mana；右上角：属性圆牌
  const first = info.skills[0];

  if (first) {
    drawDisc(ctx, {
      x: FACE.cornerX,
      y: FACE.topY,
      radius: FACE.bead,
      fill: jadeBead(ctx, FACE.cornerX, FACE.topY, FACE.bead),
      ink: '#ffffff',
      text: first.manaCost,
      size: 38,
    });
  }

  if (info.element) {
    const tone = elementTone(scene, info.element);

    drawDisc(ctx, {
      x: W - FACE.cornerX,
      y: FACE.topY,
      radius: FACE.disc,
      fill: tone.fill,
      ink: tone.ink,
      text: info.element,
      size: 32,
    });
  }

  // 卡名：居中
  ctx.textAlign = 'center';
  ctx.fillStyle = ui.goldHi;
  ctx.font = `900 36px ${DISPLAY}`;
  ctx.fillText(info.name, W / 2, FACE.nameY, W - 84);

  // 技能（最多写两个）：一行「名字 剩余/总次数 · 每次几 Mana」，下面是按字换行的介绍（第一个最多两行，第二个一行）
  const textWidth = W - FACE.textX * 2;
  let y = FACE.skillY;
  ctx.textAlign = 'left';

  info.skills.slice(0, 2).forEach((skill, k) => {
    const title = `${skill.name} ${skill.left}/${skill.total} · 每次 ${skill.manaCost} Mana`;
    ctx.fillStyle = ui.suet;
    ctx.font = `bold 22px ${TEXT}`;
    ctx.fillText(title, FACE.textX, y, textWidth);
    y += FACE.skillGap;

    ctx.fillStyle = ui.onLacquerSoft;
    ctx.font = `19px ${TEXT}`;

    wrapLines(ctx, skill.intro, textWidth, k === 0 ? 2 : 1).forEach((line) => {
      ctx.fillText(line, FACE.textX, y);
      y += FACE.introLine;
    });

    y += FACE.skillSpace;
  });

  // 左下角：朱砂色圆牌是剩下的原生值；右下角：墨色圆牌是第一个技能还剩几次。圆牌旁边各一行小字说明
  drawDisc(ctx, {
    x: FACE.cornerX,
    y: FACE.bottomY,
    radius: FACE.disc,
    fill: ui.cinnabarDeep,
    ink: '#ffffff',
    text: info.pointsLeft,
    size: 32,
  });

  ctx.fillStyle = ui.onLacquerSoft;
  ctx.font = `17px ${TEXT}`;
  ctx.textAlign = 'left';
  ctx.fillText(`原生值（共 ${info.nativePoints}）`, FACE.cornerX + FACE.disc + 10, FACE.bottomY + 6);

  if (first) {
    drawDisc(ctx, {
      x: W - FACE.cornerX,
      y: FACE.bottomY,
      radius: FACE.disc,
      fill: ui.inkSoft,
      ink: '#ffffff',
      text: first.left,
      size: 32,
    });

    ctx.fillStyle = ui.onLacquerSoft;
    ctx.font = `17px ${TEXT}`;
    ctx.textAlign = 'right';
    ctx.fillText('技能次数', W - FACE.cornerX - FACE.disc - 10, FACE.bottomY + 6);
  }

  // 原生值用完的牌本场失效：蒙一层暗漆、图片那扇窗中间写「已用完」
  if (info.pointsLeft === 0) {
    roundRect(ctx, 4, 4, W - 8, H - 8, 28);
    ctx.fillStyle = withAlpha(ui.lacquerDeep, 0.66);
    ctx.fill();
    ctx.fillStyle = ui.onLacquer;
    ctx.font = `900 54px ${DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.fillText('已用完', W / 2, art.y + art.h / 2 + 20);
  }
};

/**
 * 一张牌的卡面贴图。update(info) 马上重画（info 见 drawFace，另外带 metadataCID 和卡种编号 cardId），
 * 卡面图片还没读过就去读，读到了自动再画一次；dispose() 释放贴图。
 * 开发审核时可提供单独取景；正式对局共用后台替换、内置横图、元数据的选择顺序。
 */
export const createFaceTexture = () => {
  const { ctx, texture } = newCanvasTexture(W, H);
  let info = null;
  let image = null;
  let currentSource = null; // 正在读取或已绘制的图片地址，使用元数据时为 CID

  /** 按最新的信息重画一次 */
  const redraw = () => {
    drawFace(ctx, { ...info, image });
    texture.needsUpdate = true;
  };

  /** 换牌时立即清除旧图；相同的图正在加载时，只更新点数等牌面信息。 */
  const update = (next) => {
    const directUrl = next.battleUrl ?? gameCardArtUrl(next.cardId, 'battle', next.name);
    const source = directUrl ?? next.metadataCID;
    info = next;
    if (source === currentSource) {
      redraw();
      return;
    }

    currentSource = source;
    image = null;
    redraw();
    if (!source) return;

    const loadedImage = directUrl ? loadImage(directUrl) : loadImageUrl(next.metadataCID).then(loadImage);
    loadedImage.then((loaded) => {
      if (!info || currentSource !== source) return;
      image = loaded;
      redraw();
    }, () => {
      if (currentSource === source) currentSource = null;
    });
  };

  /** 释放贴图，并阻止尚未完成的图片请求重画已卸载的画布。 */
  const dispose = () => {
    info = null;
    image = null;
    currentSource = null;
    texture.dispose();
  };

  return { texture, update, dispose };
};

// 牌背徽记上五个点的顺序：和战场上的五行阵一样，火在最上面，顺时针是土、金、水、木（相生的顺序）
const EMBLEM_ORDER = ['火', '土', '金', '水', '木'];

/**
 * 统一的卡背（10-30 用户要求统一卡牌背面图案纹路）：所有牌的背面、对手的扇形手牌、桌上扣着的那叠都用这一张。
 * 11-11：玉框黑漆的卡框，内芯满铺细细的金色菱格，四个角各一个金菱形；
 *   中间的徽记是五行阵：刻度环、双圆、金色五边形（相生）、里面浅色的五角星（相克）、五个角上五行颜色的小圆点、正中一粒玉珠
 */
export const getCardBackTexture = () => sharedTexture('back', W, H, (ctx) => {
  const { ui } = scene;
  const cx = W / 2;
  const cy = H / 2;
  drawFrame(ctx, null);

  // 菱格纹和徽记后面一团青玉色的光：都只画在内芯里
  ctx.save();
  roundRect(ctx, 22, 22, W - 44, H - 44, 15);
  ctx.clip();
  ctx.strokeStyle = withAlpha(ui.gold, 0.16);
  ctx.lineWidth = 1.5;

  for (let d = -H; d < W + H; d += 26) {
    ctx.beginPath();
    ctx.moveTo(d, 0);
    ctx.lineTo(d + H, H);
    ctx.moveTo(d, H);
    ctx.lineTo(d + H, 0);
    ctx.stroke();
  }

  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, 180);
  glow.addColorStop(0, withAlpha(ui.jade, 0.5));
  glow.addColorStop(1, withAlpha(ui.jade, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  // 内芯里再一道细金线
  roundRect(ctx, 32, 32, W - 64, H - 64, 10);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = withAlpha(ui.gold, 0.6);
  ctx.stroke();

  /** 在 (x, y) 画一个金色菱形，size 是半对角线长 */
  const diamond = (x, y, size) => {
    ctx.beginPath();
    ctx.moveTo(x, y - size);
    ctx.lineTo(x + size * 0.7, y);
    ctx.lineTo(x, y + size);
    ctx.lineTo(x - size * 0.7, y);
    ctx.closePath();
    ctx.fillStyle = ui.gold;
    ctx.fill();
  };

  // 四个角花
  [[50, 50], [W - 50, 50], [50, H - 50], [W - 50, H - 50]].forEach(([x, y]) => diamond(x, y, 11));

  // 中间的徽记：五行阵
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = ui.goldHi;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 刻度环：24 道
  for (let i = 0; i < 24; i += 1) {
    const angle = (i / 24) * Math.PI * 2;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * 114, Math.sin(angle) * 114);
    ctx.lineTo(Math.cos(angle) * 126, Math.sin(angle) * 126);
    ctx.stroke();
  }

  // 双圆
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, 0, 108, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 96, 0, Math.PI * 2);
  ctx.stroke();

  // 五个点：一个角朝上，顺时针
  const points = Array.from({ length: 5 }, (_, k) => {
    const angle = -Math.PI / 2 + (k * Math.PI * 2) / 5;
    return [Math.cos(angle) * 84, Math.sin(angle) * 84];
  });

  // 相克：里面的五角星（隔一个点连一笔），浅色细线
  ctx.lineWidth = 2;
  ctx.strokeStyle = withAlpha(ui.suet, 0.75);
  ctx.beginPath();
  [0, 2, 4, 1, 3, 0].forEach((k, i) => (i === 0 ? ctx.moveTo(...points[k]) : ctx.lineTo(...points[k])));
  ctx.stroke();

  // 相生：外面的金色五边形
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = ui.gold;
  ctx.beginPath();
  [0, 1, 2, 3, 4, 0].forEach((k, i) => (i === 0 ? ctx.moveTo(...points[k]) : ctx.lineTo(...points[k])));
  ctx.stroke();

  // 五个角上五行颜色的小圆点（金圈）
  points.forEach(([x, y], k) => {
    ctx.beginPath();
    ctx.arc(x, y, 12, 0, Math.PI * 2);
    ctx.fillStyle = scene.elements[EMBLEM_ORDER[k]] ?? ui.gold;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = ui.goldHi;
    ctx.stroke();
  });

  // 正中一粒玉珠
  ctx.beginPath();
  ctx.arc(0, 0, 17, 0, Math.PI * 2);
  ctx.fillStyle = jadeBead(ctx, 0, 0, 17);
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = ui.goldHi;
  ctx.stroke();
  ctx.restore();
});

/** 一个小标签的贴图：黑漆圆角底、暗金细边、浅色的字（对手的手牌头上显示剩下的点数用）。每次新建，用完要 dispose */
export const createLabelTexture = (text) => {
  const { ui } = scene;
  const { ctx, texture } = newCanvasTexture(640, 128);
  roundRect(ctx, 4, 4, 632, 120, 22);
  ctx.fillStyle = withAlpha(ui.lacquer, 0.94);
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = ui.gold;
  ctx.stroke();
  ctx.fillStyle = ui.onLacquer;
  ctx.font = `bold 44px ${TEXT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 320, 66, 600);
  return texture;
};

/**
 * 小人头上飘的数字的贴图（11-01，用户：伤害数字也飘在小人头上）：delta 是 HP 变了多少，
 * 掉血写红字「−28」、回血写绿字「+5」，描一圈粗黑边，在花里胡哨的场地上也看得清。每次新建，用完要 dispose。
 * 五行玩法第 3 步（11-02）：v2 的 HP 可能有小数（−10.78），最多留两位小数；字太宽就把字号调小，不出画布
 * （11-11：只是字体跟着换了，颜色留到 3.4 和结算特效一起改）
 * 11-12（UI 重构 3.4）：颜色跟着场景——掉血是朱砂色、回血是青玉色（和血量玉璧上飘的字一样），描边换成黑漆色
 */
export const createNumberTexture = (delta) => {
  const { ui } = scene;
  const { ctx, texture } = newCanvasTexture(256, 128);
  const amount = String(Math.round(Math.abs(delta) * 100) / 100);
  const text = delta > 0 ? `+${amount}` : `−${amount}`;

  ctx.font = `900 92px ${DISPLAY}`;
  const width = ctx.measureText(text).width;
  if (width > 236) ctx.font = `900 ${Math.floor((92 * 236) / width)}px ${DISPLAY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 14;
  ctx.strokeStyle = withAlpha(ui.lacquerDeep, 0.92);
  ctx.strokeText(text, 128, 68);
  ctx.fillStyle = delta > 0 ? ui.jadeHi : ui.cinnabarHi;
  ctx.fillText(text, 128, 68);
  return texture;
};

/** 「已盖牌」蒙层：半透明的暗漆、一圈金线，中间写「已盖牌」（我盖了牌以后，桌上我的牌盖着它） */
export const getSealTexture = () => sharedTexture('seal', W, H, (ctx) => {
  const { ui } = scene;
  roundRect(ctx, 4, 4, W - 8, H - 8, 28);
  ctx.fillStyle = withAlpha(ui.lacquerDeep, 0.7);
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = ui.gold;
  ctx.stroke();
  ctx.fillStyle = ui.goldHi;
  ctx.font = `900 62px ${DISPLAY}`;
  ctx.textAlign = 'center';
  ctx.fillText('已盖牌', W / 2, H / 2 + 20);
});

/**
 * 一方废弃区地上的框（10-31 第三次改成每方一个）：虚线圆角框，我的是我方的颜色、对手的是对方的颜色（11-11 起跟着场景）；
 * 靠外的一边写字：我的写在下边（靠我）「我的废弃区」，对手的写在上边（靠他）「对手的废弃区」。
 * 画布 256 × 340，和地上那块的宽、深（1.2 × 1.6）同比例；side 是 'me' / 'them'
 */
export const getDiscardZoneTexture = (side) => sharedTexture(`discard-${side}`, 256, 340, (ctx) => {
  const { ui, colors } = scene;
  const width = 256;
  const height = 340;
  const mine = side !== 'them';

  // 虚线框：里面一层淡淡的暗漆
  roundRect(ctx, 8, 8, width - 16, height - 16, 18);
  ctx.fillStyle = withAlpha(ui.lacquer, 0.32);
  ctx.fill();
  ctx.setLineDash([22, 14]);
  ctx.lineWidth = 6;
  ctx.strokeStyle = mine ? colors.me : colors.them;
  ctx.stroke();
  ctx.setLineDash([]);

  // 靠外的一边写字：浅色的字描一圈暗边，落在浅色的石板上也看得清
  ctx.font = `900 30px ${DISPLAY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 6;
  ctx.strokeStyle = withAlpha(ui.lacquerDeep, 0.85);
  const label = mine ? '我的废弃区' : '对手的废弃区';
  const labelY = mine ? height - 34 : 34;
  ctx.strokeText(label, width / 2, labelY);
  ctx.fillStyle = ui.onLacquer;
  ctx.fillText(label, width / 2, labelY);
});

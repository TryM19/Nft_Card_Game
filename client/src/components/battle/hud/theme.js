/**
 * 对战页界面的材质（UI 重构 3.2，2026-11-10，docs/UI重构-进度.md）。
 * 用户 11-09 定：「灵契仙山」「江湖客栈」两个场景共用同一套部件形状，只换材质。所以界面的样式表（hud.css）不写死颜色，
 * 只认一组 CSS 变量；这里把场景数据里的界面颜色（scenes.js 的 ui）写成这组变量，换场景就是换一组变量。
 * 界面里的小部件（属性圆牌、五行小图）要用场景的五行颜色，通过 SceneContext 拿到这局用的场景。
 */
import { createContext } from 'react';

import { sceneOf } from '../scenes';

// 这局用的场景：对战页在最外层给；没给的地方（比如预览页漏写）用默认的仙山
export const SceneContext = createContext(sceneOf());

// 场景的 ui 里每种颜色对应哪个 CSS 变量
const UI_VARIABLES = {
  jade: '--hud-jade',
  jadeHi: '--hud-jade-hi',
  jadeDeep: '--hud-jade-deep',
  suet: '--hud-suet',
  suetShade: '--hud-suet-shade',
  suetDeep: '--hud-suet-deep',
  lacquer: '--hud-lacquer',
  lacquerHi: '--hud-lacquer-hi',
  lacquerDeep: '--hud-lacquer-deep',
  gold: '--hud-gold',
  goldHi: '--hud-gold-hi',
  goldDeep: '--hud-gold-deep',
  cinnabar: '--hud-cinnabar',
  cinnabarHi: '--hud-cinnabar-hi',
  cinnabarDeep: '--hud-cinnabar-deep',
  silk: '--hud-silk',
  silkShade: '--hud-silk-shade',
  ink: '--hud-ink',
  inkSoft: '--hud-ink-soft',
  onLacquer: '--hud-on-lacquer',
  onLacquerSoft: '--hud-on-lacquer-soft',
  meHi: '--hud-me-hi',
  meDeep: '--hud-me-deep',
  themHi: '--hud-them-hi',
  themDeep: '--hud-them-deep',
};

/**
 * 场景 → 挂在界面最外层上的一组 CSS 变量（style 用）：界面颜色、我方 / 对方的标记色
 */
export const hudVars = (scene) => {
  const variables = {
    '--hud-me': scene.colors.me,
    '--hud-them': scene.colors.them,
  };

  Object.entries(UI_VARIABLES).forEach(([key, name]) => {
    variables[name] = scene.ui[key];
  });

  return variables;
};

/** 十六进制颜色（#RRGGBB）→ 0 ~ 1 的 [r, g, b] */
const channelsOf = (hex) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);

/** 颜色的相对亮度（0 黑 ~ 1 白，WCAG 的算法），用来决定上面压深色字还是白字 */
const luminanceOf = (hex) => {
  const [r, g, b] = channelsOf(hex).map((value) => (
    value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  ));

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** 把颜色压暗一点（amount 是 0 ~ 1，压掉几成亮度），返回 #RRGGBB */
const darken = (hex, amount) => {
  const parts = channelsOf(hex).map((value) => Math.round(value * (1 - amount) * 255));
  return `#${parts.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
};

/**
 * 一个属性的圆牌用什么底色、什么字色（对比度都在 4.5:1 以上）：
 *   浅色的（金、土）用场景的原色，上面压墨色的字；深色的（水、火）用原色压白字；
 *   不深不浅的（木）先压暗一点再压白字。不是五行的名字用灰青色
 */
export const elementTone = (scene, name) => {
  const base = scene.elements[name] ?? '#7C8A84';
  const light = luminanceOf(base);

  if (light > 0.26) return { fill: base, ink: scene.ui.ink };
  if (light > 0.13) return { fill: darken(base, 0.18), ink: '#FFFFFF' };
  return { fill: base, ink: '#FFFFFF' };
};

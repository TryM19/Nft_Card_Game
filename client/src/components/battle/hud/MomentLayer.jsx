/**
 * 对战页里盖在界面上面的一层（UI 重构 3.4，2026-11-12，docs/UI重构-进度.md）：回合横幅、结算签、胜负匾都画在这样的一层里。
 * 它和界面（hud/BattleHud）是分开的两层，所以这里再把场景的颜色写成 CSS 变量挂上（hud/theme.js 的 hudVars），
 * 用和界面一样的基准字号、两边栏的宽度（hud/layout.js 算出来的），里面的东西就能用界面那一套材质和尺寸、知道中间那一栏有多宽。
 * 这一层铺满整页、不挡鼠标（样式在 hud.css 的 .hud）；要接鼠标的（胜负匾）自己打开。
 */
import React from 'react';

import './hud.css';
import './moments.css';
import { hudVars } from './theme';

/**
 * scene：这局用的场景；layout：hud/layout.js 的 hudLayout 算出来的排法（基准字号、两边栏的宽、是不是紧凑的排法）；
 * className：这一层多加的类名；style：多加的样式（比如胜负匾离顶上多远）；children：这一层里画什么
 */
const MomentLayer = ({ scene, layout, className = '', style, children }) => (
  <div
    className={`hud hud-moment ${layout.compact ? 'is-compact' : 'is-wide'} ${className}`}
    data-scene={scene.id}
    style={{
      ...hudVars(scene),
      fontSize: layout.em,
      '--hud-column': `${layout.column}px`,
      '--hud-margin': `${layout.margin}px`,
      ...style,
    }}
  >
    {children}
  </div>
);

export default MomentLayer;

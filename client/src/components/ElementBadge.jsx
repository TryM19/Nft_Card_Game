/**
 * 属性的小圆牌（五行玩法第 3 步，11-02）：出牌面板、放大说明框里卡名旁边的那个字，比如「火」。
 * 11-10（UI 重构 3.2，docs/UI重构-进度.md）：从「带颜色边框的字」换成和战场中间五行阵上一样的小圆牌——
 *   圆牌的底色是场景的五行颜色（scenes.js 的 elements，金白、木青绿、水深蓝、火朱红、土赭黄），字压在上面
 *   （浅色的底压墨色字，深色的底压白字，hud/theme.js 的 elementTone），外面一圈细金线。
 *   场景从 SceneContext 拿（对战页在最外层给）。不是五行的属性名是灰青色的圆牌。
 */
import React, { useContext } from 'react';

import { elementTone, SceneContext } from './battle/hud/theme';

/** name：属性名；className：额外的样式（比如调字号） */
const ElementBadge = ({ name, className = '' }) => {
  const scene = useContext(SceneContext);
  const tone = elementTone(scene, name);

  return (
    <span
      className={`hud-element ${className}`}
      style={{ background: tone.fill, color: tone.ink, '--hud-element-rim': scene.colors.gold }}
    >
      {name}
    </span>
  );
};

export default ElementBadge;

/**
 * 血量玉璧（UI 重构 3.2，2026-11-10，docs/UI重构-进度.md）：一块中间有孔的圆玉，玉环就是血条——
 * 从正上方顺时针，剩多少血玉环就留多长，掉了的那段露出底下的暗槽；孔里是黑漆底、金色的 HP 数字。
 * 我方的玉环是场景的我方颜色（仙山是青玉），对方的是对方颜色（仙山是朱砂红）。
 * 和原来的血条一样（11-01）：玉环平滑缩短，后面跟一段慢半拍才缩回去的浅色拖尾，看得出刚掉了多少。
 * HP 不到开局的四分之一时数字变红、玉环一明一暗。颜色都从外面的 CSS 变量取（hud.css），这里只画形状。
 */
import React, { useId } from 'react';

// 玉环的半径和粗细（120 × 120 的画布）；周长按 100 算，玉环留多长直接写百分比
const RING_RADIUS = 43;
const RING_WIDTH = 25;

/**
 * ratio：剩余 HP 占开局 HP 的比例（0 ~ 1，超过开局 HP 按满的画）；text：孔里写的 HP 数字；
 * critical：是不是快没血了；label：给读屏和鼠标悬停看的说明（「HP 86」）；children：飘在玉璧上的「−12」「+5」
 */
const JadeBi = ({ ratio, text, critical, label, children }) => {
  const id = useId().replace(/:/g, '');
  const dash = `${(ratio * 100).toFixed(2)} 100`;
  // 数字越长字越小：三位以内最大，「87.52」这种带小数的缩小
  const size = text.length <= 3 ? 'is-short' : text.length === 4 ? 'is-medium' : 'is-long';

  return (
    <div className={`hud-bi ${critical ? 'is-critical' : ''}`} role="img" aria-label={label} title={label}>
      <svg className="hud-bi__svg" viewBox="0 0 120 120" aria-hidden="true">
        <defs>
          {/* 玉环的明暗：左上亮、右下暗。玉环那一组转了 -90°（从正上方起画），渐变的方向也跟着转，所以这里写的是转之前的方向 */}
          <linearGradient id={`${id}-jade`} x1="0.92" y1="0.08" x2="0.08" y2="0.92">
            <stop className="hud-bi__stop-hi" offset="0" />
            <stop className="hud-bi__stop-mid" offset="0.42" />
            <stop className="hud-bi__stop-deep" offset="1" />
          </linearGradient>

          {/* 金边：上亮下暗 */}
          <linearGradient id={`${id}-gold`} x1="0.2" y1="0" x2="0.8" y2="1">
            <stop className="hud-bi__gold-hi" offset="0" />
            <stop className="hud-bi__gold-mid" offset="0.5" />
            <stop className="hud-bi__gold-deep" offset="1" />
          </linearGradient>

          {/* 孔里的黑漆：左上一点漆光 */}
          <radialGradient id={`${id}-hole`} cx="0.36" cy="0.28" r="0.85">
            <stop className="hud-bi__hole-hi" offset="0" />
            <stop className="hud-bi__hole-mid" offset="0.55" />
            <stop className="hud-bi__hole-deep" offset="1" />
          </radialGradient>

          {/* 谷纹：玉璧上一粒粒凸起的小点（先画右下的暗影，再画左上的亮点） */}
          <pattern id={`${id}-grain`} width="7" height="6.06" patternUnits="userSpaceOnUse">
            <circle cx="2.05" cy="1.85" r="1" fill="rgba(0, 0, 0, 0.16)" />
            <circle cx="5.55" cy="4.88" r="1" fill="rgba(0, 0, 0, 0.16)" />
            <circle cx="1.75" cy="1.5" r="0.95" fill="rgba(255, 255, 255, 0.36)" />
            <circle cx="5.25" cy="4.53" r="0.95" fill="rgba(255, 255, 255, 0.36)" />
          </pattern>
        </defs>

        {/* 最外面一圈金边 */}
        <circle cx="60" cy="60" r="57.6" fill="none" stroke={`url(#${id}-gold)`} strokeWidth="3.4" />

        {/* 暗槽：掉了的血露出来的底 */}
        <circle className="hud-bi__groove" cx="60" cy="60" r={RING_RADIUS} fill="none" strokeWidth={RING_WIDTH} />

        {/* 玉环（从正上方起，顺时针）：拖尾、玉、谷纹三层，长度一样；拖尾慢半拍才缩 */}
        <g transform="rotate(-90 60 60)">
          <circle
            className="hud-bi__trail"
            cx="60"
            cy="60"
            r={RING_RADIUS}
            fill="none"
            strokeWidth={RING_WIDTH}
            pathLength="100"
            style={{ strokeDasharray: dash }}
          />
          <circle
            className="hud-bi__fill"
            cx="60"
            cy="60"
            r={RING_RADIUS}
            fill="none"
            stroke={`url(#${id}-jade)`}
            strokeWidth={RING_WIDTH}
            pathLength="100"
            style={{ strokeDasharray: dash }}
          />
          <circle
            className="hud-bi__fill"
            cx="60"
            cy="60"
            r={RING_RADIUS}
            fill="none"
            stroke={`url(#${id}-grain)`}
            strokeWidth={RING_WIDTH - 5}
            pathLength="100"
            style={{ strokeDasharray: dash }}
          />
        </g>

        {/* 玉环里外两道棱：外沿一道亮线，内沿一道暗线，看着是鼓起来的 */}
        <circle cx="60" cy="60" r="54.6" fill="none" stroke="rgba(255, 255, 255, 0.34)" strokeWidth="1" />
        <circle cx="60" cy="60" r="31.4" fill="none" stroke="rgba(0, 0, 0, 0.42)" strokeWidth="1.6" />

        {/* 中间的孔：黑漆底，镶一道金边 */}
        <circle cx="60" cy="60" r="29.6" fill={`url(#${id}-hole)`} stroke={`url(#${id}-gold)`} strokeWidth="1.8" />
      </svg>

      <span className={`hud-bi__value ${size}`}>{text}</span>
      {children}
    </div>
  );
};

export default JadeBi;

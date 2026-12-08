/**
 * 对战页界面用的小图标（UI 重构 3.2，2026-11-10）：都是自己画的 SVG，同一种线宽（20 格的画布上 1.6）、圆头，
 * 颜色跟着文字（currentColor），大小跟着字号（1em）。不用表情符号和字符当图标。
 */
import React from 'react';

/** 图标的外壳：20 × 20 的画布，线条的样式统一写在这里；children 是图标的线 */
const Icon = ({ children, className = '' }) => (
  <svg
    className={`hud-icon ${className}`}
    viewBox="0 0 20 20"
    width="1em"
    height="1em"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);

/** 减号（加减按钮） */
export const IconMinus = () => (
  <Icon>
    <path d="M5 10h10" />
  </Icon>
);

/** 加号（加减按钮） */
export const IconPlus = () => (
  <Icon>
    <path d="M5 10h10M10 5v10" />
  </Icon>
);

/** 叉（把牌移出、关掉） */
export const IconClose = () => (
  <Icon>
    <path d="M5.5 5.5l9 9M14.5 5.5l-9 9" />
  </Icon>
);

/**
 * 鼠标：button 是 'left' / 'right' / 'both'，对应的键涂实（操作提示里用：右键走路、左键右键都能拿牌）
 */
export const IconMouse = ({ button = 'left' }) => (
  <Icon>
    <rect x="5" y="2.5" width="10" height="15" rx="5" />
    <path d="M10 2.5v5.5M5 8h10" />
    {button !== 'right' && <path d="M10 3.3A4.2 4.2 0 0 0 5.8 7.2H10z" fill="currentColor" stroke="none" />}
    {button !== 'left' && <path d="M10 3.3a4.2 4.2 0 0 1 4.2 3.9H10z" fill="currentColor" stroke="none" />}
  </Icon>
);

/** 法阵：五边形里一个五角星（操作提示里「走进法阵放下」用） */
export const IconArray = () => (
  <Icon>
    <path d="M10 2.2l7.4 5.4-2.8 8.7H5.4L2.6 7.6z" />
    <path d="M10 2.2l4.6 14.1L2.6 7.6h14.8L5.4 16.3z" strokeWidth="1" />
  </Icon>
);

/** 往右的箭头（Mana 后面：出完以后剩多少） */
export const IconArrow = () => (
  <Icon>
    <path d="M3.5 10h12M11 5.5l4.5 4.5-4.5 4.5" />
  </Icon>
);

/** 提示条：一般的消息（圆圈里一个 i） */
export const IconInfo = () => (
  <Icon>
    <circle cx="10" cy="10" r="7.2" />
    <path d="M10 9.2v4.6M10 6.3v.2" />
  </Icon>
);

/** 提示条：成功（圆圈里一个勾） */
export const IconCheck = () => (
  <Icon>
    <circle cx="10" cy="10" r="7.2" />
    <path d="M6.6 10.3l2.3 2.3 4.5-4.9" />
  </Icon>
);

/** 提示条：失败、警告（三角里一个感叹号） */
export const IconWarn = () => (
  <Icon>
    <path d="M10 3.2l7.3 12.9H2.7z" />
    <path d="M10 8.2v3.6M10 13.9v.2" />
  </Icon>
);

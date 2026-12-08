/**
 * 对战页的提示条（UI 重构 3.2，2026-11-10）：挂在回合轴下面的一条黑漆小笺，前面一个画的图标——
 * 一般的消息是金色，成功是青玉色，失败是朱砂色。内容还是全局的 showAlert（context 里过几秒自己收掉）。
 * 别的页面还用原来的 components/Alert（等做到那些页面时再换）；原来的提示条压在画面最上面，会盖住回合轴。
 */
import React from 'react';

import { IconCheck, IconInfo, IconWarn } from './icons';

// 提示的种类 → 图标
const MARKS = { info: IconInfo, success: IconCheck, failure: IconWarn };

/** type：info / success / failure；message：提示文字 */
const HudToast = ({ type, message }) => {
  const Mark = MARKS[type] ?? IconInfo;

  return (
    <div className="hud-toast" role="status" aria-live="polite">
      {/* 换了一条消息就重新落下来一次 */}
      <div key={message} className={`hud-toast__slip hud-toast__slip--${type}`}>
        <Mark />
        <span>{message}</span>
      </div>
    </div>
  );
};

export default HudToast;

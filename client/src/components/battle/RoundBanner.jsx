/**
 * 回合开始横幅（前端美化第 3 步 · 对战动画第 3 项，11-01）：新回合开始时，画面正中从中间往两边拉开一条发光的横幅，
 * 写着「第 N 回合」和盖牌期还剩几秒（第 1 回合上面多一行「对战开始」）；拉开以后一道光从左扫到右，
 * 停一会儿字往右滑走、横幅淡掉，一共 2 秒。
 * 不挡鼠标：横幅放着的时候照样可以让小人去拿牌。这个文件不依赖 three.js，对战页直接引入。
 */
import React from 'react';
import { motion } from 'motion/react';

// 横幅各段的时长（秒）：拉开、停住、收起
const STEPS = { open: 0.35, hold: 1.25, close: 0.4 };
const TOTAL = STEPS.open + STEPS.hold + STEPS.close;

// 关键帧的时间点（占总时长的比例）：开始、拉开了、开始收起、放完
const KEY_TIMES = [0, STEPS.open / TOTAL, (STEPS.open + STEPS.hold) / TOTAL, 1];

// 横幅底和上下两条光边：从中间往两边拉开，停住，最后淡掉
const BAND_MOTION = {
  initial: { scaleX: 0, opacity: 0 },
  animate: { scaleX: [0, 1, 1, 1], opacity: [0, 1, 1, 0] },
  transition: { duration: TOTAL, times: KEY_TIMES, ease: 'easeOut' },
};

/**
 * round：第几回合；seconds：盖牌期还剩几秒（跟着倒数：刚打开页面时链和本机的时差还没估出来，第一次拿到的秒数可能不准）；
 * onDone：放完了（外面把横幅拿掉）
 */
const RoundBanner = ({ round, seconds, onDone }) => (
  <div className="pointer-events-none absolute inset-x-0 top-1/2 z-20 -translate-y-1/2 overflow-hidden">
    {/* 横幅底：两头透明、中间深紫；整条放完就通知外面 */}
    <motion.div
      className="absolute inset-0 bg-[linear-gradient(90deg,transparent,rgba(17,10,38,0.85)_20%,rgba(17,10,38,0.85)_80%,transparent)]"
      initial={BAND_MOTION.initial}
      animate={BAND_MOTION.animate}
      transition={BAND_MOTION.transition}
      onAnimationComplete={onDone}
    />

    {/* 上下两条金色的光边，和横幅底一起拉开 */}
    {['top-0', 'bottom-0'].map((edge) => (
      <motion.div
        key={edge}
        className={`absolute inset-x-0 ${edge} h-0.5 bg-gradient-to-r from-transparent via-amber-300 to-transparent shadow-[0_0_10px_rgba(252,211,77,0.9)]`}
        initial={BAND_MOTION.initial}
        animate={BAND_MOTION.animate}
        transition={BAND_MOTION.transition}
      />
    ))}

    {/* 拉开以后，一道斜着的光从左扫到右 */}
    <motion.div
      className="absolute inset-y-0 w-1/5 -skew-x-12 bg-gradient-to-r from-transparent via-white/25 to-transparent"
      initial={{ left: '-25%' }}
      animate={{ left: '105%' }}
      transition={{ delay: STEPS.open, duration: 0.9, ease: 'easeInOut' }}
    />

    {/* 字：从左边滑进来、由模糊变清楚，停住，再往右滑走淡掉 */}
    <motion.div
      className="relative flex flex-col items-center py-3 sm:py-4 font-rajdhani"
      initial={{ x: -80, opacity: 0, filter: 'blur(8px)' }}
      animate={{
        x: [-80, 0, 0, 80],
        opacity: [0, 1, 1, 0],
        filter: ['blur(8px)', 'blur(0px)', 'blur(0px)', 'blur(8px)'],
      }}
      transition={{ duration: TOTAL, times: KEY_TIMES, ease: 'easeOut' }}
    >
      {round === 1 && (
        <span className="pl-[0.5em] text-xs sm:text-sm tracking-[0.5em] text-violet-200">对战开始</span>
      )}

      {/* 「第 N 回合」：金色渐变字、外面一圈金光，字距从很宽收紧 */}
      <span className="drop-shadow-[0_0_14px_rgba(251,191,36,0.6)]">
        <motion.span
          className="block bg-gradient-to-b from-yellow-100 via-amber-300 to-amber-500 bg-clip-text text-4xl sm:text-6xl font-bold leading-tight text-transparent"
          initial={{ letterSpacing: '0.6em' }}
          animate={{ letterSpacing: '0.12em' }}
          transition={{ duration: STEPS.open + 0.25, ease: 'easeOut' }}
        >
          第 {round} 回合
        </motion.span>
      </span>

      <span className="text-sm sm:text-lg text-siteWhite">盖牌期还剩 {seconds} 秒</span>
    </motion.div>
  </div>
);

export default RoundBanner;

/**
 * 胜负画面（前端美化第 3 步 · 对战动画第 3 项，11-01）：对局结束后盖在战场上，按结果放不同的进场动画——
 *   赢了：标题后面一圈金色光芒边转边放大；「胜利」从很大砸下来、带金光；一圈金色光点从标题往外炸开
 *   输了：「失败」从上面重重落下、落地时整块内容震一下；后面的战场褪色变暗；灰烬一直往下落
 *   平局：「平局」从小放大淡入，两边各拉出一条银色的线
 *   房间取消：只淡入文字
 * 标题落定以后，下面再浮上来结束原因、双方 HP 和「回大厅」按钮。
 * 11-02（用户看了截图：胜利「不够热闹」「后面的小人看不清」，失败「不够有冲击力」「灰烬看不清」）：
 *   标题、字和按钮挪到画面上半（原来在正中，按钮正好挡住我的小人），底色只在上半那一块暗、下半透亮，光芒短一点；
 *   赢了：两边下角喷出彩带，之后彩带一直飘落，两边轮流放烟花（代替原来往上飘的金色光点）；
 *   输了：「失败」落地那一下画面闪红、一圈冲击波、从标题往外裂开裂纹，战场一下子褪色；灰烬加多加大，混着往上飘的火星
 *   （11-02 五行玩法期间，用户说裂纹先不要、以后补美术资源：只是不放 <Cracks />，组件留着）
 * 11-06（训练场第 6 步）：训练局的按钮换成「再练一局」「回训练场」——backTitle 换「回大厅」那个按钮的字，
 *   extra = { title, onClick } 时在它前面多一个按钮；链上对局不传，和原来一样。
 * 这个文件不依赖 three.js，对战页直接引入。
 */
import React, { useMemo } from 'react';
import { motion } from 'motion/react';

import CustomButton from '../CustomButton';

// 四种结果的样子：标题、标题的渐变色、标题外面的光、整个画面的底色、标题落定要多久（秒，之后浮上来下面的字和按钮）。
// 11-02：底色从上往下变透——上半（标题、字、按钮那一块，也盖住上面的信息栏）暗，下半几乎透明，后面的小人看得清
const LOOKS = {
  win: {
    title: '胜利',
    gradient: 'from-yellow-50 via-amber-300 to-amber-600',
    glow: 'drop-shadow-[0_0_28px_rgba(251,191,36,0.75)]',
    backdrop: 'linear-gradient(180deg, rgba(24,14,2,0.94) 0%, rgba(24,14,2,0.86) 24%, rgba(24,14,2,0.6) 44%, rgba(0,0,0,0.04) 64%)',
    settle: 0.75,
  },
  lose: {
    title: '失败',
    gradient: 'from-slate-100 via-rose-200 to-rose-500',
    glow: 'drop-shadow-[0_0_22px_rgba(225,29,72,0.55)]',
    backdrop: 'linear-gradient(180deg, rgba(30,4,10,0.94) 0%, rgba(30,4,10,0.86) 24%, rgba(30,4,10,0.62) 44%, rgba(0,0,0,0.18) 64%)',
    settle: 0.8,
  },
  draw: {
    title: '平局',
    gradient: 'from-white via-slate-200 to-slate-400',
    glow: 'drop-shadow-[0_0_20px_rgba(203,213,225,0.55)]',
    backdrop: 'linear-gradient(180deg, rgba(12,18,34,0.94) 0%, rgba(12,18,34,0.86) 24%, rgba(12,18,34,0.6) 44%, rgba(0,0,0,0.18) 64%)',
    settle: 0.6,
  },
  cancelled: {
    title: '房间已取消',
    gradient: 'from-white to-slate-300',
    glow: '',
    backdrop: 'rgba(0,0,0,0.7)',
    settle: 0.5,
  },
};

// 标题的进场动画：赢了从很大砸下来、由模糊变清楚；输了从上面掉下来、落地弹一下；平局从小放大；取消只淡入
const TITLE_MOTION = {
  win: {
    initial: { scale: 2.6, opacity: 0, filter: 'blur(14px)' },
    animate: {
      scale: [2.6, 0.92, 1.04, 1],
      opacity: [0, 1, 1, 1],
      filter: ['blur(14px)', 'blur(0px)', 'blur(0px)', 'blur(0px)'],
    },
    transition: { duration: 0.75, times: [0, 0.5, 0.75, 1], ease: 'easeOut' },
  },
  lose: {
    initial: { y: -180, opacity: 0 },
    animate: { y: [-180, 0, -16, 0], opacity: [0, 1, 1, 1] },
    transition: { duration: 0.8, times: [0, 0.5, 0.72, 1], ease: ['easeIn', 'easeOut', 'easeIn'] },
  },
  draw: {
    initial: { scale: 0.6, opacity: 0 },
    animate: { scale: 1, opacity: 1 },
    transition: { duration: 0.6, ease: 'easeOut' },
  },
  cancelled: {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    transition: { duration: 0.5 },
  },
};

// 赢了：「胜利」砸到最小（第一个关键帧）时光点炸开、彩带喷出来；输了：「失败」落地时闪红、裂开、整块内容震一下
const BURST_AT = TITLE_MOTION.win.transition.duration * TITLE_MOTION.win.transition.times[1];
const LAND_AT = TITLE_MOTION.lose.transition.duration * TITLE_MOTION.lose.transition.times[1];
const SHAKE_X = [0, -16, 14, -9, 5, -2, 0];
const SHAKE_Y = [0, 8, -6, 4, -2, 1, 0];

// 彩带、烟花的颜色（金、粉、蓝、紫、绿、橙）
const CONFETTI_COLORS = ['#fcd34d', '#f472b6', '#60a5fa', '#a78bfa', '#34d399', '#fb923c'];

// 烟花：放在哪（离画面左上角的百分比，都在两边，不挡标题）、什么颜色、第一次什么时候放（秒）；每处隔 FIREWORK_CYCLE 秒再放
const FIREWORKS = [
  { left: 14, top: 20, color: '#fcd34d', delay: 0.7 },
  { left: 86, top: 16, color: '#f472b6', delay: 1.3 },
  { left: 20, top: 46, color: '#60a5fa', delay: 1.9 },
  { left: 82, top: 44, color: '#34d399', delay: 2.5 },
];

const FIREWORK_CYCLE = 2.4;

// 输了：几道主裂纹
const CRACK_COUNT = 9;

/** min ~ max 之间的一个随机数 */
const between = (min, max) => min + Math.random() * (max - min);

/** 从 list 里随便挑一个 */
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** 一串点 [[x, y], …] 写成 SVG 折线路径 */
const toPath = (points) => `M${points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' L')}`;

/** 赢了：标题后面一圈金色光芒，放大出来以后一直慢慢转（往外越来越淡；11-02 短一点，少盖住下面的小人） */
const Rays = () => (
  <motion.div
    className="absolute left-1/2 top-1/2 rounded-full"
    style={{
      width: '130vmin',
      height: '130vmin',
      marginLeft: '-65vmin',
      marginTop: '-65vmin',
      background: 'repeating-conic-gradient(rgba(253,224,71,0.2) 0deg 7deg, transparent 7deg 18deg)',
      maskImage: 'radial-gradient(circle, black 10%, transparent 48%)',
      WebkitMaskImage: 'radial-gradient(circle, black 10%, transparent 48%)',
    }}
    initial={{ scale: 0.2, opacity: 0, rotate: 0 }}
    animate={{ scale: 1, opacity: 1, rotate: 360 }}
    transition={{
      default: { delay: 0.25, duration: 0.8, ease: 'easeOut' },
      rotate: { duration: 40, repeat: Infinity, ease: 'linear' },
    }}
  />
);

/** 赢了：「胜利」砸下来的那一刻，一圈金色光点从标题往外炸开（只炸一次） */
const GoldBurst = ({ count = 28 }) => {
  // 每个光点往哪飞、飞多远、多大、晚多久（打开画面时随机一次，之后不变）
  const dots = useMemo(() => Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2 + between(-0.12, 0.12);
    const distance = between(140, 320);

    return {
      key: i,
      x: Math.cos(angle) * distance,
      y: Math.sin(angle) * distance * 0.7,
      size: between(6, 12),
      delay: BURST_AT + between(0, 0.1),
    };
  }), [count]);

  return dots.map((dot) => (
    <motion.span
      key={dot.key}
      className="absolute left-1/2 top-1/2 rounded-full bg-amber-100 shadow-[0_0_12px_4px_rgba(251,191,36,0.75)]"
      style={{
        width: dot.size,
        height: dot.size,
        marginLeft: -dot.size / 2,
        marginTop: -dot.size / 2,
      }}
      initial={{ x: 0, y: 0, opacity: 0, scale: 1 }}
      animate={{ x: dot.x, y: dot.y, opacity: [0, 1, 0], scale: 0.3 }}
      transition={{ delay: dot.delay, duration: 1.3, ease: 'easeOut' }}
    />
  ));
};

/**
 * 赢了（11-02）：「胜利」砸下来的那一刻，两边下角各喷出一束彩带——往上、往中间飞，到最高处以后翻着跟头往下飘，
 * 飘出画面就没了（只喷一次，之后由 Drift 的彩带接着飘）。彩带从画面底下外面出发，喷之前看不见
 */
const ConfettiCannons = ({ count = 44 }) => {
  // 每条彩带从哪边喷、飞多远多高、颜色、大小、转多少、晚多久（打开画面时随机一次）
  const pieces = useMemo(() => Array.from({ length: count }, (_, i) => {
    const side = i % 2 === 0 ? 1 : -1; // 1：左下角往右上喷；-1：右下角往左上喷
    const reach = between(12, 42);
    const height = between(55, 90);
    const spin = between(-720, 720);
    const flip = between(360, 1080);

    return {
      key: i,
      left: side === 1 ? '6%' : '94%',
      color: pick(CONFETTI_COLORS),
      width: between(6, 10),
      height: between(10, 16),
      x: ['0vw', `${side * reach * 0.85}vw`, `${side * reach}vw`, `${side * (reach + between(4, 14))}vw`],
      y: ['0vh', `${-height}vh`, `${-height * 0.55}vh`, '12vh'],
      rotate: [0, spin * 0.3, spin * 0.7, spin],
      rotateX: [0, flip * 0.3, flip * 0.7, flip],
      duration: between(2.4, 3.4),
      delay: BURST_AT + between(0, 0.25),
    };
  }), [count]);

  return pieces.map((piece) => (
    <motion.span
      key={piece.key}
      className="absolute top-full rounded-[2px]"
      style={{
        left: piece.left,
        width: piece.width,
        height: piece.height,
        backgroundColor: piece.color,
      }}
      initial={{ x: piece.x[0], y: piece.y[0] }}
      animate={{
        x: piece.x,
        y: piece.y,
        rotate: piece.rotate,
        rotateX: piece.rotateX,
      }}
      transition={{
        delay: piece.delay,
        duration: piece.duration,
        times: [0, 0.28, 0.6, 1],
        ease: ['easeOut', 'easeIn', 'linear'],
      }}
    />
  ));
};

/**
 * 一直飘的东西（循环）：direction 是 'up'（往上飘）或 'down'（往下落）；sizes 是大小范围（像素，[最小, 最大]）；
 * colors 有就每个随便挑一个颜色（彩带），没有就用 className 里的颜色；flutter 为 true 时是长条、边飘边翻跟头（彩带、灰烬片），
 * 否则是圆点（火星）。横着随机分布，每个各自的速度、起始时间、左右飘多少。
 * 11-01 原来只画圆点；11-02 加了 sizes、colors、flutter，彩带和灰烬片也用它
 */
const Drift = ({ count, direction, sizes, colors, flutter, className }) => {
  // 每个的位置、大小、颜色、速度、转多少（打开画面时随机一次）
  const items = useMemo(() => Array.from({ length: count }, (_, i) => {
    const size = between(sizes[0], sizes[1]);

    return {
      key: i,
      left: `${between(2, 98)}%`,
      width: size,
      height: flutter ? size * 1.4 : size,
      color: colors ? pick(colors) : undefined,
      duration: between(4, 7.5),
      delay: between(0, 3),
      sway: between(-50, 50),
      spin: flutter ? between(-540, 540) : 0,
      flip: flutter ? between(360, 900) : 0,
    };
  }), [count]);

  const path = direction === 'up' ? ['105vh', '-5vh'] : ['-5vh', '105vh'];

  return items.map((item) => (
    <motion.span
      key={item.key}
      className={`absolute top-0 ${className}`}
      style={{
        left: item.left,
        width: item.width,
        height: item.height,
        backgroundColor: item.color,
      }}
      initial={{ y: path[0], opacity: 0 }}
      animate={{
        y: path,
        x: [0, item.sway],
        rotate: [0, item.spin],
        rotateX: [0, item.flip],
        opacity: [0, 1, 1, 0],
      }}
      transition={{ duration: item.duration, delay: item.delay, repeat: Infinity, ease: 'linear' }}
    />
  ));
};

/**
 * 赢了（11-02）：一朵烟花——中间一闪，一圈彩色光点往外炸开、往下坠一点、淡掉；隔一会儿在同一处再放。
 * left、top：在画面上的位置（百分比）；color：颜色；delay：第一次什么时候放（秒）
 */
const Firework = ({ left, top, color, delay }) => {
  // 16 个光点往哪飞、飞多远（打开画面时随机一次）
  const sparks = useMemo(() => Array.from({ length: 16 }, (_, i) => {
    const angle = (i / 16) * Math.PI * 2 + between(-0.1, 0.1);
    const distance = between(55, 85);
    return { key: i, x: Math.cos(angle) * distance, y: Math.sin(angle) * distance };
  }), []);

  const repeat = { delay, repeat: Infinity, ease: 'easeOut' };

  return (
    <div className="absolute" style={{ left: `${left}%`, top: `${top}%` }}>
      {/* 中间一闪 */}
      <motion.span
        className="absolute -ml-6 -mt-6 h-12 w-12 rounded-full"
        style={{ background: `radial-gradient(circle, ${color}, transparent 70%)` }}
        initial={{ scale: 0, opacity: 0 }}
        animate={{ scale: [0, 1.4, 1.8], opacity: [0, 1, 0] }}
        transition={{ ...repeat, duration: 0.5, repeatDelay: FIREWORK_CYCLE - 0.5 }}
      />

      {/* 一圈光点：炸开、往下坠一点、淡掉 */}
      {sparks.map((spark) => (
        <motion.span
          key={spark.key}
          className="absolute -ml-[3px] -mt-[3px] h-1.5 w-1.5 rounded-full"
          style={{ backgroundColor: color, boxShadow: `0 0 8px 2px ${color}` }}
          initial={{ x: 0, y: 0, opacity: 0 }}
          animate={{ x: [0, spark.x, spark.x * 1.1], y: [0, spark.y, spark.y + 28], opacity: [0, 1, 0] }}
          transition={{ ...repeat, duration: 1.1, times: [0, 0.45, 1], repeatDelay: FIREWORK_CYCLE - 1.1 }}
        />
      ))}
    </div>
  );
};

/**
 * 生成一套裂纹（输了用，打开画面时随机一次）：从标题中间往外的几道主裂纹（一串折线，有的分一个叉），
 * 再加一圈把主裂纹连起来的环形裂纹。返回 [{ key, d 路径, delay 晚多久开始裂（秒） }]
 */
const makeCracks = () => {
  const cracks = [];
  const ring = [];

  for (let i = 0; i < CRACK_COUNT; i += 1) {
    let angle = (i / CRACK_COUNT) * Math.PI * 2 + between(-0.2, 0.2);
    let x = Math.cos(angle) * between(70, 100);
    let y = Math.sin(angle) * between(35, 55);
    const points = [[x, y]];
    const segments = 4 + Math.floor(Math.random() * 3);

    for (let s = 0; s < segments; s += 1) {
      angle += between(-0.5, 0.5);
      const length = between(30, 65);
      x += Math.cos(angle) * length;
      y += Math.sin(angle) * length;
      points.push([x, y]);

      // 第二段的末尾有一半的机会分一个叉（3 段，往旁边歪出去）
      if (s === 1 && Math.random() < 0.5) {
        let branchAngle = angle + (Math.random() < 0.5 ? 1 : -1) * between(0.5, 0.9);
        let bx = x;
        let by = y;
        const branch = [[bx, by]];

        for (let b = 0; b < 3; b += 1) {
          branchAngle += between(-0.4, 0.4);
          const branchLength = between(25, 55);
          bx += Math.cos(branchAngle) * branchLength;
          by += Math.sin(branchAngle) * branchLength;
          branch.push([bx, by]);
        }

        cracks.push({ key: `branch-${i}`, d: toPath(branch), delay: 0.08 });
      }
    }

    ring.push(points[1]);
    cracks.push({ key: `main-${i}`, d: toPath(points), delay: between(0, 0.05) });
  }

  cracks.push({ key: 'ring', d: toPath([...ring, ring[0]]), delay: 0.12 });
  return cracks;
};

/**
 * 输了（11-02）：「失败」落地那一下，从标题往外裂开的裂纹，像玻璃被砸裂——每道先画一条暗的底线、再画一条亮的细线，
 * 0.28 秒裂开，之后一直留着。SVG 一个单位就是一个像素，原点在标题中间
 */
const Cracks = () => {
  const cracks = useMemo(makeCracks, []);

  return (
    <svg
      className="absolute left-1/2 top-1/2 -ml-[1000px] -mt-[1000px] h-[2000px] w-[2000px] overflow-visible"
      viewBox="-1000 -1000 2000 2000"
    >
      {cracks.map((crack) => (
        <g key={crack.key}>
          {[['rgba(0,0,0,0.55)', 4], ['rgba(255,228,230,0.85)', 1.5]].map(([stroke, width]) => (
            <motion.path
              key={stroke}
              d={crack.d}
              fill="none"
              stroke={stroke}
              strokeWidth={width}
              strokeLinejoin="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ delay: LAND_AT + crack.delay, duration: 0.28, ease: 'easeOut' }}
            />
          ))}
        </g>
      ))}
    </svg>
  );
};

/** 输了（11-02）：「失败」落地时从标题往外扩散的一圈冲击波 */
const Shockwave = () => (
  <motion.span
    className="absolute left-1/2 top-1/2 -ml-20 -mt-20 h-40 w-40 rounded-full border-4 border-rose-300/80"
    initial={{ scale: 0.3, opacity: 0 }}
    animate={{ scale: [0.3, 0.5, 3.2], opacity: [0, 0.9, 0] }}
    transition={{ delay: LAND_AT, duration: 0.65, times: [0, 0.08, 1], ease: 'easeOut' }}
  />
);

/** 输了（11-02）：「失败」落地那一下，整个画面闪一下红 */
const RedFlash = () => (
  <motion.div
    className="pointer-events-none absolute inset-0 bg-red-600"
    initial={{ opacity: 0 }}
    animate={{ opacity: [0, 0.55, 0] }}
    transition={{ delay: LAND_AT, duration: 0.5, times: [0, 0.15, 1], ease: 'easeOut' }}
  />
);

/** 平局：标题旁边的一条银色的线，side 是 'left' / 'right'，从靠标题的那头往外长出来 */
const SilverLine = ({ side }) => (
  <motion.span
    className={`h-0.5 w-12 sm:w-32 from-slate-200 to-transparent ${side === 'left' ? 'bg-gradient-to-l' : 'bg-gradient-to-r'}`}
    style={{ originX: side === 'left' ? 1 : 0 }}
    initial={{ scaleX: 0 }}
    animate={{ scaleX: 1 }}
    transition={{ delay: 0.3, duration: 0.6, ease: 'easeOut' }}
  />
);

/**
 * outcome：'win' / 'lose' / 'draw' / 'cancelled'；detail：标题下面那行字（结束原因、第几回合、双方 HP），空的就不写；
 * onBack：点了「回大厅」
 */
const EndScreen = ({ outcome, detail, onBack, backTitle = '回大厅', extra = null }) => {
  const look = LOOKS[outcome] ?? LOOKS.cancelled;
  const title = TITLE_MOTION[outcome] ?? TITLE_MOTION.cancelled;

  return (
    <div className="fixed inset-0 z-30 overflow-hidden">
      {/* 输了：「失败」落地那一下，后面的战场一下子褪色变暗（放在底色下面，底色的暗红不跟着褪色） */}
      {outcome === 'lose' && (
        <motion.div
          className="absolute inset-0"
          initial={{ backdropFilter: 'grayscale(0) brightness(1)' }}
          animate={{ backdropFilter: 'grayscale(0.9) brightness(0.65)' }}
          transition={{ delay: LAND_AT, duration: 0.5, ease: 'easeOut' }}
        />
      )}

      {/* 底色：上半（标题、字、按钮那一块）暗，往下越来越透（11-02） */}
      <motion.div
        className="absolute inset-0"
        style={{ background: look.backdrop }}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.6 }}
      />

      {/* 满屏的特效：赢了是喷出来的彩带、一直飘落的彩带、两边的烟花；输了是往下落的灰烬、往上飘的火星 */}
      <div className="pointer-events-none absolute inset-0">
        {outcome === 'win' && (
          <>
            <ConfettiCannons />
            <Drift
              count={26}
              direction="down"
              sizes={[6, 10]}
              colors={CONFETTI_COLORS}
              flutter
              className="rounded-[2px]"
            />
            {FIREWORKS.map((firework) => (
              <Firework
                key={firework.color}
                left={firework.left}
                top={firework.top}
                color={firework.color}
                delay={firework.delay}
              />
            ))}
          </>
        )}
        {outcome === 'lose' && (
          <>
            <Drift count={40} direction="down" sizes={[5, 10]} flutter className="rounded-[2px] bg-slate-200/90" />
            <Drift
              count={16}
              direction="up"
              sizes={[3, 6]}
              className="rounded-full bg-orange-400 shadow-[0_0_10px_3px_rgba(251,146,60,0.75)]"
            />
          </>
        )}
      </div>

      {/* 标题、下面的字和按钮：放在画面上半（11-02，原来在正中会挡住我的小人）；输了「失败」落地时整块震一下 */}
      <motion.div
        className="relative flex h-full flex-col items-center justify-start gap-4 px-4 pt-[18vh]"
        animate={outcome === 'lose' ? { x: SHAKE_X, y: SHAKE_Y } : undefined}
        transition={{ delay: LAND_AT, duration: 0.5, ease: 'easeOut' }}
      >
        <div className="relative flex items-center gap-4">
          {/* 以标题为中心的特效（这一层没有大小，正好在标题中间；标题在它后面写、盖在它上面）：
              赢了是光芒和炸开的光点，输了是裂纹和冲击波 */}
          {(outcome === 'win' || outcome === 'lose') && (
            <div className="pointer-events-none absolute left-1/2 top-1/2">
              {outcome === 'win' && (
                <>
                  <Rays />
                  <GoldBurst />
                </>
              )}
              {outcome === 'lose' && (
                <>
                  {/* 裂纹（Cracks）11-02 先拿掉：用户说以后补美术资源 */}
                  <Shockwave />
                </>
              )}
            </div>
          )}

          {outcome === 'draw' && <SilverLine side="left" />}

          {/* 金光 / 红光挂在外面这一层，里面那层的模糊动画不会把它盖掉 */}
          <span className={`relative ${look.glow}`}>
            <motion.h1
              className={`bg-gradient-to-b ${look.gradient} bg-clip-text pl-[0.15em] font-rajdhani text-6xl sm:text-8xl font-bold leading-tight tracking-[0.15em] text-transparent`}
              initial={title.initial}
              animate={title.animate}
              transition={title.transition}
            >
              {look.title}
            </motion.h1>
          </span>

          {outcome === 'draw' && <SilverLine side="right" />}
        </div>

        {/* 标题落定以后浮上来：结束原因和双方 HP、回大厅 */}
        <motion.div
          className="flex flex-col items-center gap-4"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: look.settle, duration: 0.45, ease: 'easeOut' }}
        >
          {detail && <p className="text-center font-rajdhani text-lg sm:text-2xl text-siteWhite">{detail}</p>}
          <div className="flex flex-wrap justify-center gap-4">
            {extra && <CustomButton title={extra.title} handleClick={extra.onClick} />}
            <CustomButton title={backTitle} handleClick={onBack} />
          </div>
        </motion.div>
      </motion.div>

      {/* 输了：落地那一下整个画面闪红（盖在最上面，一闪就没） */}
      {outcome === 'lose' && <RedFlash />}
    </div>
  );
};

export default EndScreen;

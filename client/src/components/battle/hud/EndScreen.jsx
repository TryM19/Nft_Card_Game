/**
 * 胜负画面（UI 重构 3.4，2026-11-12，docs/UI重构-进度.md）：对局结束后，画面上面挂出一块黑漆金字匾
 * （和界面的黑漆板同一个框：委角、两道金线，上下各一行回纹，大字后面淡淡地垫着牌背上那个五行阵），
 * 匾上是大字、一道线、结束原因和双方 HP、按钮。
 * 匾紧贴着画面顶上（盖住顶上的回合轴；窄屏连上面那一排双方的小玉璧也盖住，双方最后的 HP 匾上有），
 * 下面大半个画面留给小人的胜负动作。四种结果：
 *   赢了：金字「胜利」。匾从很大砸下来，落定时漆面上扫过一道光、匾边上两圈金线往外散开、一把金箔从匾后面炸出来；
 *         两边下角喷出桃花瓣和金箔，之后花瓣一直飘落，两边轮流放礼花（颜色跟着场景：仙山是桃花瓣）；大字后面的五行阵慢慢转
 *   输了：朱砂字「失败」。匾从上面重重落下、弹一下，落地时整块震一下、画面闪一下朱砂色、匾边上一圈朱砂色的线往外散开，
 *         后面的战场一下子褪色变暗；纸灰一直往下落，混着往上飘的火星
 *   平局：羊脂玉色的「平局」。匾从小放大淡入，后面的战场褪一点色
 *   房间取消：只淡入，后面垫一层暗漆
 * 大字落定以后，线从正中往两边长出来，下面浮上来结束原因和按钮。
 * 原来是 components/battle/EndScreen.jsx（紫色按钮、渐变字、转圈的金光、彩带、烟花），那个文件没动，对战页改成引入这一个。
 * 进场的节奏（砸下来、落地、震动、褪色）照原来的；用户 11-02 定的没变：字和按钮在画面上半、不挡小人，失败不放裂纹。
 * 系统里设了「减少动态效果」的人：不放满屏飘的东西、不震、不闪，匾只淡入。
 * 这个文件不依赖 three.js，对战页直接引入。
 */
import React, { useMemo } from 'react';
import { motion, useReducedMotion } from 'motion/react';

import MomentLayer from './MomentLayer';

// 四种结果：匾上的大字、大字落定要多久（秒，之后长出线、浮上来下面的字和按钮）
const LOOKS = {
  win: { title: '胜利', settle: 0.75 },
  lose: { title: '失败', settle: 0.8 },
  draw: { title: '平局', settle: 0.6 },
  cancelled: { title: '房间已取消', settle: 0.5 },
};

// 匾的进场动画：赢了从很大砸下来、回弹一下；输了从上面掉下来、落地弹一下；平局从小放大；取消只淡入
const PLAQUE_MOTION = {
  win: {
    initial: { scale: 2.2, opacity: 0 },
    animate: { scale: [2.2, 0.94, 1.03, 1], opacity: [0, 1, 1, 1] },
    transition: { duration: 0.75, times: [0, 0.5, 0.75, 1], ease: 'easeOut' },
  },
  lose: {
    initial: { y: '-130%', opacity: 0 },
    animate: { y: ['-130%', '0%', '-7%', '0%'], opacity: [0, 1, 1, 1] },
    transition: { duration: 0.8, times: [0, 0.5, 0.72, 1], ease: ['easeIn', 'easeOut', 'easeIn'] },
  },
  draw: {
    initial: { scale: 0.82, opacity: 0 },
    animate: { scale: 1, opacity: 1 },
    transition: { duration: 0.6, ease: 'easeOut' },
  },
  cancelled: {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    transition: { duration: 0.5 },
  },
};

// 设了「减少动态效果」时匾的进场：只淡入
const CALM_MOTION = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  transition: { duration: 0.5 },
};

// 赢了：匾砸到最小（第一个关键帧）时金箔炸开、花瓣喷出来；输了：匾落地时闪一下、震一下、战场褪色
const BURST_AT = PLAQUE_MOTION.win.transition.duration * PLAQUE_MOTION.win.transition.times[1];
const LAND_AT = PLAQUE_MOTION.lose.transition.duration * PLAQUE_MOTION.lose.transition.times[1];
const SHAKE_X = [0, -16, 14, -9, 5, -2, 0];
const SHAKE_Y = [0, 8, -6, 4, -2, 1, 0];

// 礼花：放在哪（离画面左上角的百分比，都在两边，不挡匾）、第一次什么时候放（秒）；每处隔 BURST_CYCLE 秒再放
const SIDE_BURSTS = [
  { left: 14, top: 24, delay: 0.7 },
  { left: 86, top: 20, delay: 1.3 },
  { left: 20, top: 50, delay: 1.9 },
  { left: 82, top: 48, delay: 2.5 },
];

const BURST_CYCLE = 2.4;

// 飘着的小片底下一点点影子：落在浅色的云海和石台上也看得出边
const FLAKE_SHADOW = '0 1px 2px rgba(48, 30, 30, 0.3)';

/** min ~ max 之间的一个随机数 */
const between = (min, max) => min + Math.random() * (max - min);

/** 从 list 里随便挑一个 */
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** 一片金箔的样子（场景的金色，小方片）；size 是边长（像素） */
const foilLook = (scene, size) => ({
  width: size,
  height: size,
  borderRadius: 1,
  background: `linear-gradient(135deg, ${scene.ui.goldHi}, ${scene.ui.gold} 55%, ${scene.ui.goldDeep})`,
  boxShadow: FLAKE_SHADOW,
});

/**
 * 赢了以后飘的一片东西的样子：七成是花瓣（两头尖的小片，颜色是场景给的 celebrate：仙山是桃花瓣），三成是金箔。
 * size 是大小（像素）
 */
const festiveLook = (scene, size) => {
  if (Math.random() < 0.3) return foilLook(scene, size * 0.85);

  return {
    width: size,
    height: size * 1.3,
    borderRadius: '100% 0',
    background: pick(scene.celebrate ?? [scene.ui.cinnabarHi]),
    boxShadow: FLAKE_SHADOW,
  };
};

/**
 * 输了以后往下落的一片纸灰的样子（发白的小长片，底下一点深色的影子：用户 11-02 说过灰烬看不清，
 * 所以比后面褪了色的战场亮得多）；size 是宽（像素）
 */
const ashLook = (scene, size) => ({
  width: size,
  height: size * 1.4,
  borderRadius: 2,
  background: pick([scene.ui.suet, scene.ui.suetShade, scene.ui.onLacquer]),
  boxShadow: '0 1px 3px rgba(0, 0, 0, 0.55)',
  opacity: 0.95,
});

/** 输了以后往上飘的一粒火星的样子（朱砂色的小圆点，带一圈火光）；size 是直径（像素） */
const emberLook = (scene, size) => ({
  width: size,
  height: size,
  borderRadius: '50%',
  background: scene.ui.cinnabarHi,
  boxShadow: `0 0 10px 3px ${scene.ui.cinnabar}`,
});

// 匾上垫在大字后面的五行阵（和牌背上的徽记是同一个图）：五个顶点离圆心 34（画布是 100 × 100，圆心在正中），第一个朝上
const EMBLEM_POINTS = Array.from({ length: 5 }, (_, i) => {
  const angle = -Math.PI / 2 + (i * Math.PI * 2) / 5;
  return [Math.cos(angle) * 34, Math.sin(angle) * 34];
});

/** 按 order 给的顺序把五个顶点连成一圈，写成 SVG 路径（顺着连是五边形，隔一个连是五角星） */
const emblemPath = (order) => (
  `M${order.map((i) => EMBLEM_POINTS[i].map((value) => value.toFixed(2)).join(' ')).join('L')}Z`
);

/**
 * 五行阵的线稿：外面两圈、五边形（相生）、里面的五角星（相克）、五个顶点上各一个小圆。
 * 外面套一层：往下渐渐隐掉的遮罩在外层，赢了以后慢慢转的是里面的图（遮罩不跟着转）
 */
const Emblem = () => (
  <div className="hud-end__emblem">
    <svg viewBox="-50 -50 100 100">
      <circle r="47" />
      <circle r="43.5" strokeDasharray="0.6 3" />
      <path d={emblemPath([0, 1, 2, 3, 4])} />
      <path d={emblemPath([0, 2, 4, 1, 3])} />
      {EMBLEM_POINTS.map(([x, y]) => (
        <circle key={x} className="hud-end__emblem-node" cx={x.toFixed(2)} cy={y.toFixed(2)} r="3.4" />
      ))}
    </svg>
  </div>
);

/** 赢了：匾砸下来的那一刻，一把金箔从匾后面往四周炸开、翻着飞出去（只炸一次） */
const FoilBurst = ({ scene, count = 34 }) => {
  // 每片金箔往哪飞、飞多远、多大、转多少、晚多久（打开画面时随机一次，之后不变）
  const foils = useMemo(() => Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2 + between(-0.12, 0.12);
    const distance = between(220, 470);
    const size = between(8, 14);

    return {
      key: i,
      look: foilLook(scene, size),
      offset: -size / 2,
      x: Math.cos(angle) * distance,
      y: Math.sin(angle) * distance * 0.6,
      spin: between(-540, 540),
      delay: BURST_AT + between(0, 0.1),
    };
  }), [count]);

  return foils.map((foil) => (
    <motion.span
      key={foil.key}
      className="hud-end__flake"
      style={{ ...foil.look, marginLeft: foil.offset, marginTop: foil.offset }}
      initial={{ x: 0, y: 0, opacity: 0, scale: 1 }}
      animate={{
        x: foil.x,
        y: foil.y,
        rotate: foil.spin,
        opacity: [0, 1, 1, 0],
        scale: 0.55,
      }}
      transition={{ delay: foil.delay, duration: 1.4, ease: 'easeOut' }}
    />
  ));
};

/**
 * 赢了：匾砸下来的那一刻，两边下角各喷出一束花瓣和金箔——往上、往中间飞，到最高处以后翻着跟头往下飘，
 * 飘出画面就没了（只喷一次，之后由 Drift 接着飘）。从画面底下外面出发，喷之前看不见
 */
const FlakeCannons = ({ scene, count = 48 }) => {
  // 每一片从哪边喷、飞多远多高、样子、转多少、晚多久（打开画面时随机一次）
  const flakes = useMemo(() => Array.from({ length: count }, (_, i) => {
    const side = i % 2 === 0 ? 1 : -1; // 1：左下角往右上喷；-1：右下角往左上喷
    const reach = between(12, 42);
    const height = between(55, 90);
    const spin = between(-720, 720);
    const flip = between(360, 1080);

    return {
      key: i,
      left: side === 1 ? '6%' : '94%',
      look: festiveLook(scene, between(8, 13)),
      x: ['0vw', `${side * reach * 0.85}vw`, `${side * reach}vw`, `${side * (reach + between(4, 14))}vw`],
      y: ['0vh', `${-height}vh`, `${-height * 0.55}vh`, '12vh'],
      rotate: [0, spin * 0.3, spin * 0.7, spin],
      rotateX: [0, flip * 0.3, flip * 0.7, flip],
      duration: between(2.4, 3.4),
      delay: BURST_AT + between(0, 0.25),
    };
  }), [count]);

  return flakes.map((flake) => (
    <motion.span
      key={flake.key}
      className="hud-end__flake hud-end__flake--below"
      style={{ ...flake.look, left: flake.left }}
      initial={{ x: flake.x[0], y: flake.y[0] }}
      animate={{
        x: flake.x,
        y: flake.y,
        rotate: flake.rotate,
        rotateX: flake.rotateX,
      }}
      transition={{
        delay: flake.delay,
        duration: flake.duration,
        times: [0, 0.28, 0.6, 1],
        ease: ['easeOut', 'easeIn', 'linear'],
      }}
    />
  ));
};

/**
 * 一直飘的东西（循环）：direction 是 'up'（往上飘）或 'down'（往下落）；lookOf() 每次给一片的样子（宽、高、颜色）；
 * flutter 为 true 时边飘边翻跟头（花瓣、金箔、纸灰），否则不转（火星）。
 * 横着随机分布，每一片各自的速度、起始时间、左右飘多少
 */
const Drift = ({ count, direction, lookOf, flutter = false }) => {
  // 每一片的位置、样子、速度、转多少（打开画面时随机一次）
  const items = useMemo(() => Array.from({ length: count }, (_, i) => ({
    key: i,
    left: `${between(2, 98)}%`,
    look: lookOf(),
    duration: between(4, 7.5),
    delay: between(0, 3),
    sway: between(-50, 50),
    spin: flutter ? between(-540, 540) : 0,
    flip: flutter ? between(360, 900) : 0,
  })), [count]);

  const path = direction === 'up' ? ['105vh', '-5vh'] : ['-5vh', '105vh'];

  return items.map((item) => (
    <motion.span
      key={item.key}
      className="hud-end__flake hud-end__flake--top"
      style={{ ...item.look, left: item.left }}
      initial={{ y: path[0], opacity: 0 }}
      animate={{
        y: path,
        x: [0, item.sway],
        rotate: [0, item.spin],
        rotateX: [0, item.flip],
        opacity: [0, item.look.opacity ?? 1, item.look.opacity ?? 1, 0],
      }}
      transition={{ duration: item.duration, delay: item.delay, repeat: Infinity, ease: 'linear' }}
    />
  ));
};

/**
 * 赢了：一处礼花——一圈金线先散开，一把花瓣和金箔从中间炸出来、往下坠、翻着淡掉；隔一会儿在同一处再放。
 * left、top：在画面上的位置（百分比）；delay：第一次什么时候放（秒）
 */
const SideBurst = ({ scene, left, top, delay }) => {
  // 16 片往哪飞、飞多远、样子、转多少（打开画面时随机一次）
  const flakes = useMemo(() => Array.from({ length: 16 }, (_, i) => {
    const angle = (i / 16) * Math.PI * 2 + between(-0.15, 0.15);
    const distance = between(60, 110);

    return {
      key: i,
      look: festiveLook(scene, between(7, 11)),
      x: Math.cos(angle) * distance,
      y: Math.sin(angle) * distance,
      spin: between(-360, 360),
    };
  }), []);

  const repeat = { delay, repeat: Infinity, ease: 'easeOut' };

  return (
    <div className="hud-end__burst" style={{ left: `${left}%`, top: `${top}%` }}>
      {/* 一圈金线散开 */}
      <motion.span
        className="hud-end__puff"
        initial={{ scale: 0.1, opacity: 0 }}
        animate={{ scale: [0.1, 1.2, 1.9], opacity: [0, 0.9, 0] }}
        transition={{ ...repeat, duration: 0.6, repeatDelay: BURST_CYCLE - 0.6 }}
      />

      {/* 花瓣和金箔：炸开、往下坠、淡掉 */}
      {flakes.map((flake) => (
        <motion.span
          key={flake.key}
          className="hud-end__flake"
          style={flake.look}
          initial={{ x: 0, y: 0, opacity: 0 }}
          animate={{
            x: [0, flake.x, flake.x * 1.15],
            y: [0, flake.y, flake.y + 60],
            rotate: [0, flake.spin * 0.5, flake.spin],
            opacity: [0, 1, 0],
          }}
          transition={{ ...repeat, duration: 1.5, times: [0, 0.4, 1], repeatDelay: BURST_CYCLE - 1.5 }}
        />
      ))}
    </div>
  );
};

/**
 * scene：这局用的场景；layout：hud/layout.js 的 hudLayout 算出来的排法（界面的大小）；
 * outcome：'win' / 'lose' / 'draw' / 'cancelled'；
 * detail：大字下面那行字（「结束原因 · 第几回合 · 双方 HP」，用「 · 」隔开的几段；一行放不下时只在两段中间换行），空的就不写；
 * onBack：点了「回大厅」；backTitle：那个按钮上的字（训练局是「回训练场」）；
 * extra：{ title, onClick } 时前面多一个主按钮（训练局的「再练一局」），不传就只有一个按钮
 */
const EndScreen = ({ scene, layout, outcome, detail, onBack, backTitle = '回大厅', extra = null }) => {
  const calm = useReducedMotion(); // 系统里设了「减少动态效果」
  const kind = LOOKS[outcome] ? outcome : 'cancelled';
  const look = LOOKS[kind];
  const plaque = calm ? CALM_MOTION : PLAQUE_MOTION[kind];
  const lively = !calm;
  const facts = detail ? detail.split(' · ') : []; // 大字下面那行字拆成几段

  return (
    <MomentLayer
      scene={scene}
      layout={layout}
      className={`hud-end hud-end--${kind}`}
      style={{
        '--hud-end-settle': `${calm ? 0.3 : look.settle}s`,
        '--hud-end-land': `${kind === 'win' ? BURST_AT : LAND_AT}s`,
      }}
    >
      {/* 输了：匾落地那一下，后面的战场和界面一下子褪色变暗；平局：慢慢褪一点色 */}
      {kind === 'lose' && (
        <motion.div
          className="hud-end__dim"
          initial={{ backdropFilter: 'grayscale(0) brightness(1)' }}
          animate={{ backdropFilter: 'grayscale(0.9) brightness(0.65)' }}
          transition={{ delay: calm ? 0 : LAND_AT, duration: 0.5, ease: 'easeOut' }}
        />
      )}
      {kind === 'draw' && (
        <motion.div
          className="hud-end__dim"
          initial={{ backdropFilter: 'grayscale(0) brightness(1)' }}
          animate={{ backdropFilter: 'grayscale(0.5) brightness(0.9)' }}
          transition={{ duration: 0.8, ease: 'easeOut' }}
        />
      )}

      {/* 房间取消：后面垫一层暗漆 */}
      {kind === 'cancelled' && (
        <motion.div
          className="hud-end__veil"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.6 }}
        />
      )}

      {/* 满屏飘的东西：赢了是喷出来的花瓣和金箔、一直飘落的花瓣、两边的礼花；输了是往下落的纸灰、往上飘的火星 */}
      {lively && (
        <div className="hud-end__sky" aria-hidden="true">
          {kind === 'win' && (
            <>
              <FlakeCannons scene={scene} />
              <Drift count={30} direction="down" flutter lookOf={() => festiveLook(scene, between(8, 12))} />
              {SIDE_BURSTS.map((burst) => (
                <SideBurst
                  key={burst.delay}
                  scene={scene}
                  left={burst.left}
                  top={burst.top}
                  delay={burst.delay}
                />
              ))}
            </>
          )}
          {kind === 'lose' && (
            <>
              <Drift count={46} direction="down" flutter lookOf={() => ashLook(scene, between(6, 12))} />
              <Drift count={16} direction="up" lookOf={() => emberLook(scene, between(3, 6))} />
            </>
          )}
        </div>
      )}

      {/* 匾：放在画面最上面；输了，匾落地时整块震一下 */}
      <motion.div
        className="hud-end__stage"
        animate={kind === 'lose' && lively ? { x: SHAKE_X, y: SHAKE_Y } : undefined}
        transition={{ delay: LAND_AT, duration: 0.5, ease: 'easeOut' }}
      >
        <motion.div
          className="hud-end__drop"
          initial={plaque.initial}
          animate={plaque.animate}
          transition={plaque.transition}
        >
          {/* 垫在匾后面的特效：匾落定时从匾边上往外散开的线（赢了两圈金线，输了一圈朱砂色；裂纹用户 11-02 说先不要），
              赢了还有从匾正中炸出来的金箔 */}
          {lively && (kind === 'win' || kind === 'lose') && (
            <>
              <span className="hud-end__ring" aria-hidden="true" />
              {kind === 'win' && <span className="hud-end__ring hud-end__ring--late" aria-hidden="true" />}
            </>
          )}
          {lively && kind === 'win' && (
            <div className="hud-end__anchor" aria-hidden="true">
              <FoilBurst scene={scene} />
            </div>
          )}

          <div className="hud-end__plaque" role="dialog" aria-label={look.title}>
            {/* 漆面：大字后面淡淡的五行阵；赢了，匾落定的时候漆面上扫过一道光 */}
            <div className={`hud-end__face ${kind === 'win' && lively ? 'is-glossy' : ''}`} aria-hidden="true">
              {kind !== 'cancelled' && <Emblem />}
            </div>

            <h1 className="hud-end__title">{look.title}</h1>
            <span className="hud-end__rule" aria-hidden="true" />

            {/* 大字落定以后浮上来：结束原因和双方 HP、按钮 */}
            <div className="hud-end__foot">
              {facts.length > 0 && (
                <p className="hud-end__detail">
                  {facts.map((fact, index) => (
                    // eslint-disable-next-line react/no-array-index-key
                    <span key={index} className="hud-end__fact">
                      {fact}
                      {index < facts.length - 1 && <span className="hud-end__sep" aria-hidden="true">·</span>}
                    </span>
                  ))}
                </p>
              )}
              <div className="hud-end__actions">
                {extra && (
                  <button type="button" className="hud-button hud-button--main" onClick={extra.onClick}>
                    {extra.title}
                  </button>
                )}
                <button type="button" className={`hud-button ${extra ? '' : 'hud-button--main'}`} onClick={onBack}>
                  {backTitle}
                </button>
              </div>
            </div>
          </div>
        </motion.div>
      </motion.div>

      {/* 输了：匾落地那一下整个画面闪一下朱砂色（盖在最上面，一闪就没） */}
      {kind === 'lose' && lively && (
        <motion.div
          className="hud-end__flash"
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, 0.5, 0] }}
          transition={{ delay: LAND_AT, duration: 0.5, times: [0, 0.15, 1], ease: 'easeOut' }}
        />
      )}
    </MomentLayer>
  );
};

export default EndScreen;

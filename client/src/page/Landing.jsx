/**
 * Landing —— 首页（路由 "/"，前端美化第 1 步，10-28）
 * 以前一进游戏就是注册页，现在先看到这个首页：
 *   - 第一屏：3D 背景（星云、火星、星河，components/landing/HeroScene.jsx）+ 大标题 + 「开始游戏」
 *     （原来是漂浮的卡牌环，10-28 用户说旧卡牌素材不要用，先换成星河，补上新美术后再启用，见 HERO_CARD_IMAGES）
 *   - 往下滚：三个玩法亮点、四步开战、卡牌走马灯、页脚
 *     （卡牌走马灯 10-29 也先撤掉了旧卡牌素材：MARQUEE_CARD_IMAGES 是空的时候这一块整个不显示，补上新美术后再启用）
 * 「开始游戏」：已经注册的去大厅（/create-battle），没注册的去注册页（/register），入场引导弹窗在那里再出来。
 * 首页本身不弹入场引导（见 components/OnboardModal.jsx）。
 */
import React, { lazy, Suspense, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, useScroll } from 'motion/react';

import { useGlobalContext } from '../context';
import { getAssets } from '../assets/assetStore';

// 3D 背景只在首页用，单独打包，按需加载
const HeroScene = lazy(() => import('../components/landing/HeroScene'));

const TITLE = 'AVAX GODS';

// 第一屏背景里卡牌环用的图片。用户 10-28 说旧卡牌素材不要用，先空着，背景显示星河；
// 以后补上新的卡牌美术，把图片地址（10 张左右）放进来，背景就换成卡牌环
const HERO_CARD_IMAGES = [];

// 「更多卡牌，等你收集」走马灯用的图片。用户 10-29 说也先撤掉旧卡牌素材：空着的时候整块不显示；
// 以后补上新的卡牌美术，把图片地址放进来（排成两行，前一半第一行、后一半第二行），这一块就会出现
const MARQUEE_CARD_IMAGES = [];
const MARQUEE_ROW_A = MARQUEE_CARD_IMAGES.slice(0, Math.ceil(MARQUEE_CARD_IMAGES.length / 2));
const MARQUEE_ROW_B = MARQUEE_CARD_IMAGES.slice(Math.ceil(MARQUEE_CARD_IMAGES.length / 2));

// 三个玩法亮点：图标是内联 SVG 路径（24×24 的画布）
const FEATURES = [
  {
    title: '卡牌是你的链上资产',
    text: '每一张卡都是我们自己的 Avalanche L1 上的 NFT，属性、技能、发行量写在合约里，谁也改不了。',
    icon: 'M4 6a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM17 7l2.6.7a2 2 0 0 1 1.4 2.4l-2.4 9a2 2 0 0 1-2.4 1.4',
  },
  {
    title: '盖牌、亮牌，同时出手',
    text: '双方先盖牌、再亮牌，链上只看得到哈希。谁也偷看不到对面出了什么，拼的是判断。',
    icon: 'M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6zM9 12l2 2 4-4',
  },
  {
    title: '技能和效果，规则可升级',
    text: '点火、治疗、眩晕、削弱……效果数值在规则合约里，以后加新玩法只换规则，不动你的卡。',
    icon: 'M12 2c1 3 4 5 4 9a4 4 0 0 1-8 0c0-1.5.6-2.7 1.4-3.6C9.6 9 10 10 11 10.5 10.5 7 12 4 12 2zM8 18h8M9 21h6',
  },
];

// 四步开战
const STEPS = [
  { title: '连接钱包', text: 'MetaMask 一键连接，自动切到我们的链' },
  { title: '领 02', text: '02 是链上付手续费的币，游戏里点一下就领' },
  { title: '注册玩家', text: '起个昵称（可以用中文），挑一个你的小人' },
  { title: '带 8 张卡开战', text: '开房或加入别人的房间，盖牌、亮牌，一决胜负' },
];

// 一些动画参数：从下往上淡入
const fadeUp = {
  hidden: { opacity: 0, y: 40 },
  visible: { opacity: 1, y: 0 },
};

/** 一个淡入的区块：滚到可见范围时从下往上浮现，delay 用来让同一排的几个错开出现 */
const Reveal = ({ children, delay = 0, className = '' }) => (
  <motion.div
    className={className}
    variants={fadeUp}
    initial="hidden"
    whileInView="visible"
    viewport={{ once: true, amount: 0.3 }}
    transition={{ duration: 0.7, delay, ease: [0.22, 1, 0.36, 1] }}
  >
    {children}
  </motion.div>
);

/** 区块标题：小字眉标 + 大标题 */
const SectionTitle = ({ eyebrow, title }) => (
  <Reveal className="text-center mb-14">
    <p className="font-rajdhani tracking-[0.4em] text-sm text-violet-300/80 uppercase">{eyebrow}</p>
    <h2 className="mt-3 text-3xl sm:text-5xl font-bold text-white">{title}</h2>
  </Reveal>
);

/** 卡牌走马灯的一行：图片排两遍首尾相接，整行匀速平移，reverse 为 true 时反方向 */
const Marquee = ({ images, reverse = false }) => (
  <div className="landing-marquee-mask overflow-hidden py-3">
    <div className={`landing-marquee flex gap-6 w-max ${reverse ? 'landing-marquee-reverse' : ''}`}>
      {[...images, ...images].map((src, index) => (
        <img
          // eslint-disable-next-line react/no-array-index-key
          key={`${src}-${index}`}
          src={src}
          alt="卡牌"
          className="h-56 w-auto object-contain transition-transform duration-300 hover:-translate-y-3 hover:scale-105 drop-shadow-[0_10px_25px_rgba(127,70,240,0.35)]"
          loading="lazy"
        />
      ))}
    </div>
  </div>
);

/** 首页 */
const Landing = () => {
  const navigate = useNavigate();
  const { player } = useGlobalContext();
  const { ui } = getAssets();
  const featuresRef = useRef(null);
  const scrollRef = useRef(null);

  // 页面的滚动进度（0 = 顶部，1 = 底部）交给 3D 背景：往下滚时星河下沉淡出、星云上移变色、星空转过去，
  // 背景一直有星云和星空，不会变成纯黑（10-29 用户：往下滑是纯黑背景，要改）
  const { scrollYProgress } = useScroll({ container: scrollRef });

  /** 「开始游戏」：注册过的去大厅，没注册（或者还没连钱包）的去注册页 */
  const start = () => navigate(player?.registered ? '/create-battle' : '/register');

  /** 「了解玩法」：平滑滚到玩法亮点 */
  const scrollToFeatures = () => featuresRef.current?.scrollIntoView({ behavior: 'smooth' });

  /** 「训练场」（训练场第 6 步，11-06）：和 NPC 练习，不用钱包，直接去 */
  const goTraining = () => navigate('/training');

  return (
    <div
      ref={scrollRef}
      className="landing relative h-screen overflow-y-auto overflow-x-hidden bg-[#07040f] text-white"
    >
      {/* 3D 背景固定在窗口里，内容从上面滚过；加载完之前先显示一层渐变 */}
      <div className="fixed inset-0 z-0">
        <Suspense fallback={<div className="landing-fallback absolute inset-0" />}>
          <HeroScene cardImages={HERO_CARD_IMAGES} scrollProgress={scrollYProgress} />
        </Suspense>
      </div>
      <div className="landing-vignette pointer-events-none fixed inset-0 z-0" />

      {/* 顶栏 */}
      <header className="relative z-20 flex items-center justify-between px-6 sm:px-12 py-6">
        <img src={ui.logo} alt="logo" className="w-[150px] h-[48px] object-contain" />
        <button type="button" onClick={start} className="landing-ghost-btn">
          进入游戏
        </button>
      </header>

      {/* 第一屏：标题和按钮 */}
      <section
        className="relative z-10 flex min-h-[calc(100vh-96px)] flex-col items-center justify-center px-6 text-center"
      >
        {/* 标题后面压一层柔和的暗光，背景再花也看得清字 */}
        <div className="landing-hero-shade pointer-events-none absolute inset-0 -z-10" />

        <motion.p
          className="mb-6 rounded-full border border-violet-400/30 bg-white/5 px-5 py-1.5 font-rajdhani text-sm tracking-[0.25em] text-violet-200 backdrop-blur"
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8 }}
        >
          链上卡牌对战 · 运行在我们自己的 AVALANCHE L1
        </motion.p>

        <h1 className="landing-title font-rajdhani font-bold leading-none tracking-[0.06em] text-[clamp(3.5rem,11vw,10rem)]">
          {TITLE.split('').map((letter, index) => (
            <motion.span
              // eslint-disable-next-line react/no-array-index-key
              key={index}
              className="inline-block"
              initial={{ opacity: 0, y: 60, filter: 'blur(12px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              transition={{ duration: 0.9, delay: 0.25 + index * 0.07, ease: [0.22, 1, 0.36, 1] }}
            >
              {letter === ' ' ? ' ' : letter}
            </motion.span>
          ))}
        </h1>

        <motion.p
          className="mt-6 max-w-2xl text-lg sm:text-2xl text-violet-100/90"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 1, delay: 1.1 }}
        >
          收集链上卡牌，和对手同时出牌，一局定胜负
        </motion.p>

        <motion.div
          className="mt-12 flex flex-wrap items-center justify-center gap-5"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 1.4 }}
        >
          <button type="button" onClick={start} className="landing-glow-btn">
            开始游戏
          </button>
          <button type="button" onClick={goTraining} className="landing-ghost-btn">
            训练场
          </button>
          <button type="button" onClick={scrollToFeatures} className="landing-ghost-btn">
            了解玩法
          </button>
        </motion.div>

        {/* 往下滚的提示 */}
        <motion.div
          className="absolute bottom-8 flex flex-col items-center gap-2 text-violet-200/70"
          animate={{ y: [0, 10, 0] }}
          transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
        >
          <span className="font-rajdhani text-xs tracking-[0.3em]">SCROLL</span>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </motion.div>
      </section>

      {/* 玩法亮点 */}
      <section ref={featuresRef} className="relative z-10 px-6 sm:px-12 py-28">
        {/* 两团慢慢漂动的彩色光，背景不单调 */}
        <div className="landing-orb landing-orb-violet left-[-8%] top-[10%]" />
        <div className="landing-orb landing-orb-pink right-[-6%] bottom-[0%]" />

        <SectionTitle eyebrow="Gameplay" title="不一样的卡牌对战" />
        <div className="mx-auto grid max-w-6xl gap-8 md:grid-cols-3">
          {FEATURES.map((feature, index) => (
            <Reveal key={feature.title} delay={index * 0.15}>
              <div className="landing-card group h-full p-8">
                <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500/40 to-fuchsia-500/20 ring-1 ring-violet-400/40 transition-transform duration-500 group-hover:rotate-6 group-hover:scale-110">
                  <svg
                    width="28"
                    height="28"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#e9d5ff"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d={feature.icon} />
                  </svg>
                </div>
                <h3 className="text-2xl font-bold text-white">{feature.title}</h3>
                <p className="mt-4 leading-relaxed text-violet-100/75">{feature.text}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* 四步开战 */}
      <section className="landing-grid relative z-10 px-6 sm:px-12 py-28">
        <div className="landing-orb landing-orb-cyan left-[30%] top-[20%]" />

        <SectionTitle eyebrow="How to start" title="四步开战" />
        <div className="relative mx-auto grid max-w-6xl gap-8 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step, index) => (
            <Reveal key={step.title} delay={index * 0.12}>
              <div className="relative h-full rounded-2xl border border-white/10 bg-white/[0.03] p-7 backdrop-blur">
                <span className="landing-step-number font-rajdhani text-6xl font-bold">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <h3 className="mt-3 text-xl font-bold text-white">{step.title}</h3>
                <p className="mt-2 text-violet-100/70">{step.text}</p>
              </div>
            </Reveal>
          ))}
        </div>
        <Reveal className="mt-16 flex justify-center" delay={0.2}>
          <button type="button" onClick={start} className="landing-glow-btn">
            现在开始
          </button>
        </Reveal>
      </section>

      {/* 卡牌走马灯：先停用，补上新的卡牌美术（MARQUEE_CARD_IMAGES）才显示 */}
      {MARQUEE_CARD_IMAGES.length > 0 && (
        <section className="relative z-10 bg-[#07040f] py-24">
          <SectionTitle eyebrow="Cards" title="更多卡牌，等你收集" />
          <Marquee images={MARQUEE_ROW_A} />
          <Marquee images={MARQUEE_ROW_B} reverse />
        </section>
      )}

      {/* 页脚 */}
      <footer className="relative z-10 border-t border-white/10 bg-[#07040f]/50 backdrop-blur-md px-6 py-10 text-center font-rajdhani text-violet-200/60">
        AVAX GODS · 链上卡牌对战 · 02CardPlayTestChain
      </footer>
    </div>
  );
};

export default Landing;

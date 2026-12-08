/**
 * AvatarShowcase —— 整页的小人展示台（前端美化 2.3，11-03）：选择小人页（/avatar）和注册页（/register）共用。
 * 3D 展示台（AvatarStage）铺满页面，上面浮着：顶栏（Logo + 各页放的 headerRight）、大标题、
 * 底部的左右切换和名字介绍，再下面是各页自己的内容（children）。
 * 选中哪款、在做什么动作由 useAvatarShowcase 管：点台子上的小人、点左右箭头、按键盘左右键都能换。
 * 这些原来写在 AvatarPage.jsx 里（10-29），11-03 挪到这里给注册页也用。
 */
import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';

import Alert from '../Alert';
import { getAssets } from '../../assets/assetStore';
import { AVATARS, DEFAULT_AVATAR, avatarById } from '../../avatars/catalog';
import { useGlobalContext } from '../../context';

// 3D 展示台单独打包，按需加载
const AvatarStage = lazy(() => import('./AvatarStage'));

// 一次性动作（攻击、受击）以外，选中小人时先开心地跳一会儿，再回到待机
const CHEER_SECONDS = 1.6;

/**
 * 展示台上选中哪款、在做什么动作。返回 { selected, avatar, action, actionKey, select, step, play, onActionEnd, adopt }：
 * select 换一款并开心地跳一会儿；step(±1) 按顺序换；adopt 给页面读到存的选择时用（玩家还没自己换过才换，也不跳）。
 * 键盘左右键也能换；焦点在输入框里时不管（注册页要打昵称）
 */
export const useAvatarShowcase = (initial = DEFAULT_AVATAR) => {
  const [selected, setSelected] = useState(initial);
  const [action, setAction] = useState('idle');
  const [actionKey, setActionKey] = useState(0);
  const cheerTimer = useRef(null);
  const touched = useRef(false); // 玩家自己换过小人没有

  /** 让选中的小人做一个动作（同一个动作连点也会重新播） */
  const play = (id) => {
    clearTimeout(cheerTimer.current);
    setAction(id);
    setActionKey((key) => key + 1);
  };

  /** 选中一款小人：先跳一会儿表示开心，再回到待机 */
  const select = (id) => {
    touched.current = true;
    setSelected(id);
    play('win');
    cheerTimer.current = setTimeout(() => setAction('idle'), CHEER_SECONDS * 1000);
  };

  /** 按左右切换小人：direction 是 -1（上一个）或 1（下一个），首尾相接 */
  const step = (direction) => {
    const index = AVATARS.findIndex((item) => item.id === selected);
    select(AVATARS[(index + direction + AVATARS.length) % AVATARS.length].id);
  };

  /** 页面读到存的选择时用：玩家还没自己换过才换成 id，也不跳 */
  const adopt = (id) => {
    if (!touched.current) setSelected(id);
  };

  // 键盘左右键切换小人（每次渲染重新绑定，拿到最新的选中状态）；在输入框里按的不算
  useEffect(() => {
    // 按下左右方向键时切换
    const onKey = (event) => {
      if (event.target.closest?.('input, textarea')) return;
      if (event.key === 'ArrowLeft') step(-1);
      if (event.key === 'ArrowRight') step(1);
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // 离开页面时清掉「跳完回到待机」的定时器
  useEffect(() => () => clearTimeout(cheerTimer.current), []);

  /** 攻击、受击播完：回到待机 */
  const onActionEnd = () => setAction('idle');

  return { selected, avatar: avatarById(selected), action, actionKey, select, step, play, onActionEnd, adopt };
};

/**
 * 整页展示台：showcase 是 useAvatarShowcase 的返回值；headerRight 放在顶栏右边；title 是大标题；
 * children 放在名字介绍下面（各页自己的按钮、输入框）。全局提示条也从这里冒出来（这两页没套 PageHOC）。
 * picking 为 false 时只给看、不能选（11-03 注册页：注册好了才能选）：台子上谁都不选中、点了没反应，也不显示左右切换和名字
 */
const AvatarShowcase = ({ showcase, headerRight, title, picking = true, children }) => {
  const navigate = useNavigate();
  const { showAlert } = useGlobalContext();
  const { ui } = getAssets();
  const { selected, avatar, action, actionKey, select, step, onActionEnd } = showcase;

  return (
    <div className="relative h-screen overflow-hidden bg-[#07040f] text-white">
      {showAlert?.status && <Alert type={showAlert.type} message={showAlert.message} />}

      {/* 3D 展示台铺满整个页面，文字和按钮浮在上面；不能选的时候不接鼠标 */}
      <div className={`absolute inset-0 ${picking ? '' : 'pointer-events-none'}`}>
        <Suspense fallback={<div className="landing-fallback absolute inset-0" />}>
          <AvatarStage
            selected={picking ? selected : null}
            onSelect={picking ? select : undefined}
            action={action}
            actionKey={actionKey}
            onActionEnd={onActionEnd}
          />
        </Suspense>
      </div>

      {/* 顶栏：Logo（点了回首页）和各页自己放的东西 */}
      <header className="pointer-events-none relative z-10 flex items-center justify-between px-6 sm:px-12 py-6">
        <img
          src={ui.logo}
          alt="logo"
          className="pointer-events-auto w-[150px] h-[48px] object-contain cursor-pointer"
          onClick={() => navigate('/')}
        />
        <div className="pointer-events-auto flex items-center gap-4">{headerRight}</div>
      </header>

      <h1 className="pointer-events-none relative z-10 mt-2 text-center text-3xl sm:text-5xl font-bold">{title}</h1>

      {/* 底部：名字、介绍、左右切换（能选的时候才有），下面是各页自己的内容。手机上名字那块收窄到 200 像素（介绍换行），两边的箭头才放得下 */}
      <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col items-center gap-5 px-6 pb-10">
        {picking && (
          <div className="flex items-center gap-3 sm:gap-6">
            <button type="button" className="avatar-arrow" onClick={() => step(-1)} aria-label="上一个">‹</button>

            <AnimatePresence mode="wait">
              <motion.div
                key={avatar.id}
                className="w-[200px] sm:w-auto sm:min-w-[260px] text-center"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.25 }}
              >
                <h2
                  className="text-4xl font-bold"
                  style={{ color: avatar.color, textShadow: `0 0 24px ${avatar.color}88` }}
                >
                  {avatar.name}
                </h2>
                <p className="mt-2 text-violet-100/80">{avatar.description}</p>
              </motion.div>
            </AnimatePresence>

            <button type="button" className="avatar-arrow" onClick={() => step(1)} aria-label="下一个">›</button>
          </div>
        )}

        {children}
      </div>
    </div>
  );
};

export default AvatarShowcase;

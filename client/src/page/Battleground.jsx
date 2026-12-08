/**
 * 换战场页（路由 "/battleground"）：列出可选的对战场景，点一个就保存并返回上一页。
 * 11-09（UI 重构 3.1，docs/UI重构-进度.md）：原来列的是教程带来的图片战场（资源服务 / 后台「战场」管理的背景图），
 *   改成列代码画的 3D 场景（components/battle/scenes.js）：「灵契仙山」「江湖客栈」；还没做好的场景显示「制作中」、选不了。
 *   卡片上暂时用场景的底色当预览，整页的样式等第 6 步再重做
 */
import React from 'react';
import { useNavigate } from 'react-router-dom';

import styles from '../styles';
import { Alert } from '../components';
import { getAssets } from '../assets/assetStore';
import { useGlobalContext } from '../context';
import { SCENES, sceneOf } from '../components/battle/scenes';

/** 换战场页：每个场景一张卡，点做好了的就选它 */
const Battleground = () => {
  const { setShowAlert, showAlert, setBattleGround, battleGround } = useGlobalContext();
  const navigate = useNavigate();
  const { ui } = getAssets(); // 页面背景可以来自资源服务（后台「界面素材」）
  const current = sceneOf(battleGround).id; // 现在用的场景（旧的图片战场算仙山）

  // 选中场景：存进全局状态和 localStorage，提示一下，1 秒后返回上一页；没做好的不能选
  const chooseScene = (scene) => {
    if (!scene.ready) {
      setShowAlert({ status: true, type: 'info', message: `「${scene.name}」还在制作中` });
      return;
    }

    setBattleGround(scene.id);
    localStorage.setItem('battleground', scene.id);
    setShowAlert({ status: true, type: 'info', message: `已选「${scene.name}」` });

    setTimeout(() => {
      navigate(-1);
    }, 1000);
  };

  return (
    <div
      className={`${styles.flexCenter} ${styles.battlegroundContainer}`}
      style={ui.landing ? { backgroundImage: `url(${ui.landing})` } : undefined}
    >
      {showAlert?.status && <Alert type={showAlert.type} message={showAlert.message} />}

      <h1 className={`${styles.headText} text-center`}>选择对战场景</h1>

      <div className={`${styles.flexCenter} ${styles.battleGroundsWrapper}`}>
        {SCENES.map((scene) => (
          <button
            type="button"
            key={scene.id}
            className={`${styles.flexCenter} ${styles.battleGroundCard} ${scene.ready ? '' : 'opacity-60 cursor-not-allowed'}`}
            onClick={() => chooseScene(scene)}
          >
            <div className="w-full h-full rounded-md" style={{ background: scene.page }} />
            <div
              className="absolute inset-x-4 bottom-4 rounded-md px-3 py-2 text-left"
              style={{ background: scene.colors.ink }}
            >
              <p className={styles.battleGroundCardText}>
                {scene.name}
                {scene.id === current && '（正在用）'}
                {!scene.ready && '（制作中）'}
              </p>
              <p className="font-rajdhani text-lg text-white/90">{scene.intro}</p>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
};

export default Battleground;

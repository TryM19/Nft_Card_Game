/** 以访客身份操作正式训练场和对战页。只有读链目录换成本地归档，出牌和结算仍走训练 API。 */
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { GlobalContext } from '../src/context';
import Training from '../src/page/Training';
import { TrainingBattle } from '../src/page/Battle';
import '../src/index.css';

/** 用浏览器自己的时钟记录每次施法标签的实际出现和移除，供本机开发者工具核对时长。 */
function watchSkillDurations() {
  if (!new URLSearchParams(window.location.search).has('timings')) return undefined;
  const root = document.getElementById('root');
  let current = null;
  let started = 0;

  /** 同一技能的计时跨过普通战报重绘，相邻两次同名施法按各自的元素区分。 */
  const observe = () => {
    const next = root.querySelector('.board-skill');
    if (next === current) return;
    const now = performance.now();
    if (current) console.debug('[技能实战计时]', current.getAttribute('aria-label'), Math.round(now - started), 'ms');
    current = next;
    started = now;
  };

  const observer = new MutationObserver(observe);
  observer.observe(root, { childList: true, subtree: true });
  return () => observer.disconnect();
}

/** 为两页提供同一名访客、仙山场景及和游戏一致的临时提示条。 */
function SkillTraining() {
  const [showAlert, setShowAlert] = useState(null);
  useEffect(watchSkillDurations, []);

  useEffect(() => {
    if (!showAlert?.status) return undefined;
    const timer = setTimeout(() => setShowAlert(null), 5000);
    return () => clearTimeout(timer);
  }, [showAlert]);

  /** 在隔离的审核入口解释访客身份。 */
  const connectWallet = () => setShowAlert({ status: true, type: 'info', message: '本地规则快照训练使用访客身份。' });

  return (
    <GlobalContext.Provider value={{
      catalog: __SKILL_REVIEW_CATALOG__, player: null, blockNumber: 0, clockOffset: 0,
      battleGround: 'xianshan', showAlert, setShowAlert, connectWallet,
    }}>
      <Routes>
        <Route path="/training" element={<>
          <p style={{ textAlign: 'center', background: '#142021', color: '#e3ddc8', fontSize: 13 }}>本地规则快照 · 规则 v3 / 配置 8</p>
          <Training />
        </>} />
        <Route path="/training/:matchId" element={<TrainingBattle />} />
        <Route path="*" element={<Navigate to="/training" replace />} />
      </Routes>
    </GlobalContext.Provider>
  );
}

createRoot(document.getElementById('root')).render(<BrowserRouter><SkillTraining /></BrowserRouter>);

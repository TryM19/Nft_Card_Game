/**
 * 管理后台主界面：先用资源服务的令牌登录，登录后分三个页面——
 * 「链上卡牌」（连钱包管理卡牌合约，链改造阶段 D）、「资源库」（链上卡种只读列表、战场、界面素材）
 * 和「美术资源」（游戏已停用的旧卡牌图片，10-25 起）。
 */
import { useCallback, useEffect, useState } from 'react';

import { API_URL, getToken, setToken, UNAUTHORIZED_EVENT } from './api';
import ArtAssetsPage from './components/ArtAssetsPage';
import ChainCardsPage from './components/chain/ChainCardsPage';
import Login from './components/Login';
import ResourceLibrary from './components/ResourceLibrary';
import Toast from './components/Toast';

const PAGES = [
  { id: 'chain', label: '链上卡牌' },
  { id: 'resources', label: '资源库' },
  { id: 'art', label: '美术资源' },
];

/** 后台根组件：没登录显示登录页，登录后按页面显示「链上卡牌」「资源库」或「美术资源」 */
const App = () => {
  const [loggedIn, setLoggedIn] = useState(() => !!getToken());
  const [page, setPage] = useState('chain');
  const [toast, setToast] = useState(null);

  // 弹一条右上角提示（type 是 success 或 error）
  const notify = useCallback((message, type = 'success') => setToast({ message, type, at: Date.now() }), []);

  // 退出登录：清掉令牌，回到登录页
  const logout = useCallback(() => {
    setToken('');
    setLoggedIn(false);
  }, []);

  // 任何请求返回 401（令牌改了或失效）都回到登录页
  useEffect(() => {
    // 收到「令牌无效」事件时退出登录并提示
    const onUnauthorized = () => {
      logout();
      notify('令牌无效或已更换，请重新登录', 'error');
    };

    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [logout, notify]);

  return (
    <div className="min-h-screen">
      <Toast toast={toast} onClose={() => setToast(null)} />

      <header className="border-b border-white/10 bg-siteDimBlack">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center gap-4 justify-between">
          <div>
            <h1 className="text-xl font-bold">AVAX Gods 管理后台</h1>
            <p className="text-xs text-siteWhite mt-1">资源服务：{API_URL}</p>
          </div>
          {loggedIn && (
            <button type="button" className="btn-ghost" onClick={logout}>退出登录</button>
          )}
        </div>
        {loggedIn && (
          <nav className="max-w-6xl mx-auto px-4 sm:px-6 flex gap-1">
            {PAGES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setPage(item.id)}
                className={`px-4 py-2 text-sm font-semibold border-b-2 transition-colors ${
                  page === item.id ? 'border-siteViolet text-white' : 'border-transparent text-siteWhite hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        )}
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
        {!loggedIn && <Login onLogin={() => setLoggedIn(true)} />}
        {loggedIn && page === 'chain' && <ChainCardsPage notify={notify} />}
        {loggedIn && page === 'resources' && <ResourceLibrary notify={notify} />}
        {loggedIn && page === 'art' && <ArtAssetsPage notify={notify} />}
      </main>
    </div>
  );
};

export default App;

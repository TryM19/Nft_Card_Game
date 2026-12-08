import { useState } from 'react';

import { request, setToken } from '../api';

/** 用资源服务的 ADMIN_TOKEN 登录：先调 /api/admin/me 试一下，对了才保存 */
const Login = ({ onLogin }) => {
  const [token, setTokenInput] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // 提交令牌：调 /api/admin/me 验证，通过就保存并进入后台，失败显示原因
  const submit = async (event) => {
    event.preventDefault();
    if (!token.trim()) return;

    setBusy(true);
    setError('');

    try {
      await request('/api/admin/me', { token: token.trim() });
      setToken(token.trim());
      onLogin();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="panel max-w-md mx-auto mt-16 p-6 flex flex-col gap-4">
      <h2 className="text-lg font-bold">管理员登录</h2>
      <p className="text-sm text-siteWhite">
        令牌就是资源服务的 <code className="text-white">ADMIN_TOKEN</code>：
        <br />
        用 Docker 跑时，在根目录的 <code className="text-white">.env</code> 里；
        <br />
        用 <code className="text-white">npm run dev</code> 跑时，在 <code className="text-white">asset-server/.env</code> 里。
      </p>
      <input
        type="password"
        className="input"
        placeholder="管理员令牌"
        value={token}
        onChange={(e) => setTokenInput(e.target.value)}
        autoComplete="current-password"
      />
      {error && <p className="text-sm text-red-400">{error}</p>}
      <button type="submit" className="btn-primary self-start" disabled={busy || !token.trim()}>
        {busy ? '验证中…' : '登录'}
      </button>
    </form>
  );
};

export default Login;

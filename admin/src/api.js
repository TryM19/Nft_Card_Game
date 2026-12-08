/**
 * 调用资源服务的小封装。
 * 令牌存在 sessionStorage：关掉浏览器标签页就失效，比 localStorage 安全一点。
 */
export const API_URL = (import.meta.env.VITE_ASSET_API_URL || 'http://localhost:4000').replace(/\/+$/, '');

const TOKEN_KEY = 'avaxgods-admin-token';

/** 读保存在 sessionStorage 里的管理员令牌，没有返回空字符串 */
export const getToken = () => {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
};

/** 保存令牌；传空值就删除（退出登录） */
export const setToken = (token) => {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* 无痕模式拿不到 sessionStorage 时，只在内存里有效 */
  }
};

/** 令牌失效时通知 App 回到登录页 */
export const UNAUTHORIZED_EVENT = 'avaxgods-admin-unauthorized';

/**
 * @param {string} path   比如 '/api/admin/cards'
 * @param {object} [opts] method、form（FormData）、json（对象，按 JSON 发送，链改造阶段 D 加）、token（登录时用来试令牌）
 */
export const request = async (path, { method = 'GET', form, json, token = getToken() } = {}) => {
  const headers = token ? { authorization: `Bearer ${token}` } : {};
  if (json !== undefined) headers['content-type'] = 'application/json';

  let res;

  try {
    res = await fetch(API_URL + path, {
      method,
      headers,
      body: json !== undefined ? JSON.stringify(json) : form,
    });
  } catch {
    throw new Error(`连不上资源服务（${API_URL}），请确认它已启动`);
  }

  if (res.status === 401) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));

  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(data?.error || `请求失败（HTTP ${res.status}）`);
  return data;
};

/** 把普通对象转成 FormData，值为 undefined / null 的字段跳过 */
export const toForm = (fields) => {
  const form = new FormData();

  Object.entries(fields).forEach(([key, value]) => {
    if (value !== undefined && value !== null) form.append(key, value);
  });

  return form;
};

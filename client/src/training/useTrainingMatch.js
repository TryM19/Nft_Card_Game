/**
 * 训练局的读对局 hook（训练场第 6 步，11-06）：返回和链上对局的 useMatch（chain/useMatch.js）一样的东西
 * { match, config, log, now, error, reload }，对战页的显示部分不用分两套。
 *   - 每 0.5 秒问一次训练服务；内容没变就不更新（免得页面每 0.5 秒白白重画一遍）
 *   - now（秒）按训练服务的时钟算：本机时间 + 时差（时差 = 服务器时间 − 发请求和收到回复的中间时刻），倒计时和服务器一致
 * id 为空时什么都不做：对战页同时调 useMatch 和它（hook 不能按条件调用），只有一个是有效的。
 * 训练服务说没有这局（404：训练服务重启过，或者打完超过 30 分钟被清掉了）就不再问，gone 变成 true，对战页提示回训练场。
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { fetchTrainingMatch } from './api';

const POLL_MS = 500;
const NO_LOG = [];

/** 返回 { match, config, log, now, error, reload, gone }；match 第一次读完之前是 null */
export const useTrainingMatch = (id) => {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [gone, setGone] = useState(false); // 训练服务上已经没有这局了
  const [offset, setOffset] = useState(0); // 训练服务的时钟比本机快几秒
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const [version, setVersion] = useState(0); // reload 用：加 1 就马上重读
  const lastText = useRef('');

  // 每秒走一次钟（时差变了马上按新的算）
  useEffect(() => {
    setNow(Math.floor(Date.now() / 1000 + offset));
    const timer = setInterval(() => setNow(Math.floor(Date.now() / 1000 + offset)), 1000);
    return () => clearInterval(timer);
  }, [offset]);

  // 马上重读一次（盖牌、认输之后用，不用等下一次轮询）
  const reload = useCallback(() => setVersion((value) => value + 1), []);

  // 轮询：读一次、等 0.5 秒、再读；读失败时保留旧数据，只记下错误
  useEffect(() => {
    if (!id) return undefined;
    let alive = true;
    let timer = null;

    /** 读一次训练局，内容变了才放进 state；读完排下一次 */
    const tick = async () => {
      const sentAt = Date.now();

      try {
        const result = await fetchTrainingMatch(id);
        if (!alive) return;
        setOffset(result.serverNow - (sentAt + Date.now()) / 2000);
        const text = JSON.stringify([result.match, result.log]);

        if (text !== lastText.current) {
          lastText.current = text;
          setData(result);
        }

        setError('');
      } catch (err) {
        if (!alive) return;
        setError(err.message);

        if (err.status === 404) {
          setGone(true);
          return;
        }
      }

      if (alive) timer = setTimeout(tick, POLL_MS);
    };

    tick();

    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [id, version]);

  return {
    match: data?.match ?? null,
    config: data?.config ?? null,
    log: data?.log ?? NO_LOG,
    now,
    error,
    reload,
    gone,
  };
};

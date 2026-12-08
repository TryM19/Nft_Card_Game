/**
 * 对战页用的读链 hook（对战改造第 4 步）。
 *   - 每个新块重新读这局：对局（对战合约）、数值状态（规则合约）、出牌和结算记录（两个合约的事件）
 *   - 这局开局时的规则配置（卡种出牌加成、技能效果）按配置版本只读一次（版本开局时就定了，不会变）
 *   - 每秒更新一次「链上的现在」now（秒）：链没交易不出块，最新块的时间会停在回合开始那一刻，不能拿它当现在；
 *     用本机时间加上估算的时差 clockOffset（context 里每出一个新块估算一次），倒计时和「期限过没过」都按它算
 *     （问题集第 3 条）。真能不能发交易以 pending 模拟为准
 *   - 页面从后台切回前台时马上走钟、重读一次对局（后台标签页的定时器会被浏览器放慢，问题集第 4 条）
 */
import { useCallback, useEffect, useState } from 'react';

import { loadMatch, loadMatchConfig, loadMatchLog } from './data';

/** 估算的链上现在（秒）：本机时间 + 链比本机快的秒数 */
const chainNow = (clockOffset) => Math.floor(Date.now() / 1000 + clockOffset);

/** 返回 { match, config, log, now, error, reload }。match 第一次读完之前是 null；reload() 立刻重读一次 */
export const useMatch = (battle, matchId, blockNumber, catalog, clockOffset = 0) => {
  const [match, setMatch] = useState(null);
  const [config, setConfig] = useState(null);
  const [log, setLog] = useState([]);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => chainNow(clockOffset));
  const [version, setVersion] = useState(0); // reload 用：加 1 就重读

  // 每秒走一次钟（时差变了马上按新的时差算）；页面从后台切回前台时马上走钟、重读一次对局，不用等下一次轮询
  useEffect(() => {
    setNow(chainNow(clockOffset));
    const timer = setInterval(() => setNow(chainNow(clockOffset)), 1000);

    // 从后台切回前台
    const onVisibilityChange = () => {
      if (document.hidden) return;
      setNow(chainNow(clockOffset));
      setVersion((value) => value + 1);
    };

    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [clockOffset]);

  // 立刻重读一次（发完交易、期限到了时用，不用等下一个块）
  const reload = useCallback(() => setVersion((value) => value + 1), []);

  // 每个新块（或 reload）读对局和记录；读失败时保留旧数据，只记下错误。
  // 10-31（前端美化第 3 步）：对局和记录都读完再一起放进 state。原来先放对局、再去读记录，中间那一下对局已经进了下一回合、
  // 记录里还没有上一回合的结算，战场上刚亮的牌会飞回手里又飞出来。记录读失败时和原来一样：对局照样更新，只记下错误
  useEffect(() => {
    if (!battle || !matchId) return undefined;
    let alive = true;

    (async () => {
      try {
        const data = await loadMatch(battle, matchId);
        let rounds = null;
        let logError = '';

        if (data.state) {
          try {
            rounds = await loadMatchLog(battle, data.rules, matchId, data.rulesVersion);
          } catch (err) {
            logError = err.shortMessage ?? err.message;
          }
        }

        // 一起放进 state（React 18 会把这几个更新合成一次渲染）
        if (!alive) return;
        setMatch(data);
        setError(logError);
        if (rounds) setLog(rounds);
      } catch (err) {
        if (alive) setError(err.shortMessage ?? err.message);
      }
    })();

    return () => { alive = false; };
  }, [battle, matchId, blockNumber, version]);

  const rules = match?.rules;
  const rulesVersion = match?.rulesVersion;
  const configVersion = match?.state?.configVersion;
  const deckKey = match ? match.decks.flat().join(',') : '';

  // 规则配置：这局双方带的卡种的出牌加成、这些卡种的技能的效果（按开局时的配置版本）；
  // 规则合约是 v2 时还有规则设置、克制表、相生表、属性组合（五行玩法第 3 步）
  useEffect(() => {
    if (!rules || configVersion === undefined || !catalog || !deckKey) return undefined;
    let alive = true;
    const cardIds = [...new Set(deckKey.split(',').map(Number))];

    const skillIds = [
      ...new Set(cardIds.flatMap((id) => catalog.cardTypes[id]?.skills.map((skill) => skill.skillId) ?? [])),
    ];

    loadMatchConfig(rules, configVersion, cardIds, skillIds, rulesVersion).then(
      (data) => alive && setConfig(data),
      (err) => console.error('读这局的规则配置失败：', err),
    );

    return () => { alive = false; };
  }, [rules, rulesVersion, configVersion, deckKey, catalog ? 1 : 0]);

  return { match, config, log, now, error, reload };
};

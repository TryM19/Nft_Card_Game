/** 为训练与链上对局排队播放已结算回合。CG 完成后才播放实际损益，所有计时只服务于显示。 */
import { useEffect, useRef, useState } from 'react';

import { castsOfRound } from './cardCinematics';
import { useCastSequence } from './useCastSequence';

// 无 CG 的旧回放维持原来的 700 / 2600 毫秒；有 CG 时在最后一个落点后给战报留出时间。
const LEGACY_HIT_MS = 700;
const LEGACY_REPLAY_MS = 2600;
const CAST_REPORT_MS = 1750;
const SCENE_WAIT_MS = 3500;

/** 收到多个新回合时逐个入队，并用真实 HP 差值生成整轮反馈。 */
const replayOf = ({ entry, previous, match, catalog, skillEffects, seat, owner, enabled }) => {
  const { damageTaken, hp } = entry.result;
  const delta = (side) => (previous ? hp[side] - previous.result.hp[side] : -damageTaken[side]);

  return {
    owner, key: `${owner}/${entry.round}`, round: entry.round, entry,
    shots: enabled ? castsOfRound({ entry, decks: match.decks, catalog, seat, skillEffects }) : [],
    hits: {
      key: entry.round, me: damageTaken[seat] > 0, them: damageTaken[1 - seat] > 0,
      meDelta: delta(seat), themDelta: delta(1 - seat),
    },
  };
};

/** 首次进入只记录进度。同一回合重复轮询和滚动日志窗口都不会重播；换座位清除旧队列。 */
export const useBattleReplay = ({ log, match, catalog, skillEffects, seat, owner, enabled, ready, readError, onImpact }) => {
  const seen = useRef({ owner: null, round: 0 });
  const impact = useRef(onImpact);
  impact.current = onImpact;
  const [queue, setQueue] = useState([]);
  const [hits, setHits] = useState(null);
  const [timedOutKey, setTimedOutKey] = useState(null);
  const resolved = log.filter((entry) => entry.result);
  const fresh = seen.current.owner === owner ? resolved.find((entry) => entry.round > seen.current.round) : null;
  const playback = queue[0]?.owner === owner ? queue[0] : null;
  const waiting = Boolean(playback?.shots.length && enabled && !ready && timedOutKey !== playback.key);
  const { cast, skip } = useCastSequence(waiting || !enabled ? null : playback);

  // 快照第一次成功时从当下开始，之后根据回合号而非事件数推进。
  useEffect(() => {
    if (!match?.state || !catalog?.cardTypes || seat < 0 || readError) return;
    const latest = resolved[resolved.length - 1]?.round ?? 0;

    if (seen.current.owner !== owner) {
      seen.current = { owner, round: latest };
      setQueue([]);
      setHits(null);
      return;
    }

    if (latest <= seen.current.round) return;
    const added = [];
    resolved.forEach((entry, i) => {
      if (entry.round <= seen.current.round) return;
      added.push(replayOf({ entry, previous: resolved[i - 1], match, catalog, skillEffects, seat, owner, enabled }));
    });
    seen.current = { owner, round: latest };
    setQueue((current) => [...current, ...added]);
  }, [log, owner, seat, Boolean(match?.state), catalog, skillEffects, readError, enabled]);

  // 场景加载慢时稍等首帧；超时后仍继续界面回放和胜负结算。
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setTimeout(() => setTimedOutKey(playback.key), SCENE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [waiting, playback?.key]);

  // 结算数字、受击动作和音效按整回合只播一次，不能把连续掉血误归到某一张牌。
  const showingCasts = waiting || Boolean(cast);

  useEffect(() => {
    if (!playback || showingCasts) return undefined;
    const withCasts = Boolean(playback.shots.length && enabled);

    const hitTimer = setTimeout(() => {
      setHits(playback.hits);
      impact.current(playback.hits);
    }, withCasts ? 35 : LEGACY_HIT_MS);

    const endTimer = setTimeout(() => {
      setQueue((current) => current[0]?.key === playback.key ? current.slice(1) : current);
    }, withCasts ? CAST_REPORT_MS : LEGACY_REPLAY_MS);

    return () => {
      clearTimeout(hitTimer);
      clearTimeout(endTimer);
    };
  }, [playback?.key, showingCasts, enabled]);

  return { playback, cast, skip, hits, fresh, last: resolved[resolved.length - 1], showingCasts };
};

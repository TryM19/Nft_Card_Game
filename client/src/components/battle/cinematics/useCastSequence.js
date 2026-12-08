/** 用一个可取消的时钟逐张播放同一轮出牌。开发审核与正式对局共用，轮询重绘不会重启镜头。 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';

import { castDuration } from './cardCinematics';
import { SKILL_MOTION } from './skillMotion';

// 画面由透明素材绑定到对象。只有当前施放的音效需要下载。
const sounds = import.meta.glob('../../../assets/skill-cg/board/*.m4a', { eager: true, as: 'url' });

/** 审核入口只列出有专属棋盘动作的卡牌技能。 */
export const hasSkillFilm = (shot) => Boolean(SKILL_MOTION[shot?.film]);

/** batch 以 key 标识一次回放。still 仅供审核页将当前镜头固定在指定进度（0～1）。 */
export const useCastSequence = (batch, still = null) => {
  const reduced = Boolean(useReducedMotion());
  const [cursor, setCursor] = useState({ key: null, index: 0 });
  const key = batch?.key;
  const count = batch?.shots.length ?? 0;
  const index = cursor.key === key ? cursor.index : 0;
  const shot = batch?.shots[index];
  const media = SKILL_MOTION[shot?.film];
  const sound = media && sounds[`../../../assets/skill-cg/board/${shot.film}.m4a`];
  const duration = castDuration(count, reduced, shot);
  const shotKey = shot ? `${key}/${shot.key}` : null;
  const active = useRef(null);
  const stage = useRef(null);
  const started = useMemo(() => performance.now(), [shotKey]);
  active.current = shotKey;

  // 只结束当前这次施法，略过与计时结束同时发生时也只推进一次。
  const finish = useCallback(() => {
    if (!shotKey || active.current !== shotKey) return;
    active.current = null;
    setCursor({ key, index: index + 1 });
  }, [shotKey, key, index]);

  // 从同一个起手时刻计算退场期限，音频缓冲、战报刷新和审核拖动都不延长本次施法。
  useEffect(() => {
    if (!shotKey) return undefined;
    const remaining = Math.max(0, started + duration - performance.now());
    const timer = setTimeout(finish, remaining);
    return () => clearTimeout(timer);
  }, [shotKey, started, duration, finish]);

  /** 略过当前批次，立即使正在退出的播放器失效。 */
  const skip = () => {
    active.current = null;
    setCursor({ key, index: count });
  };
  return {
    cast: shot ? { shot, index, count, duration, reduced, still, key: shotKey, media, sound, stage, started } : null,
    skip,
  };
};

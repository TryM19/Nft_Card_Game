/** 跟随棋盘物体的两个小标签及即梦原声。所有可见的技能画面都由场内物体承载。 */
import React, { useEffect, useRef, useState } from 'react';
import { avatarById } from '../../../avatars/catalog';

let preferMuted = false;

/** 声音与棋盘共用相对进度。缓冲后从当前这一拍开始，略过即停。 */
export default function SkillCastLabels({ cast, onSkip, myKind, theirKind }) {
  const { shot, stage, media, sound, started, duration } = cast;
  const playing = cast.still === null && !cast.reduced;
  const player = useRef(null);
  const [muted, setMuted] = useState(preferMuted);
  const side = shot.side === 'me' ? '我方' : '对方';
  const receivingSide = shot.target.side === 'me' ? '我方' : '对方';
  const recipient = shot.target.kind === 'avatar' ? avatarById(shot.target.side === 'me' ? myKind : theirKind).name
    : shot.targetCardName ?? '阵地';
  const skill = shot.activation;

  useEffect(() => {
    const audio = player.current;
    if (!audio || !playing) return undefined;
    let mounted = true;
    audio.volume = .8;
    audio.muted = preferMuted;

    /** 按实际音频长度配速，拒绝有声自动播放时保留直接开启声音的入口。 */
    const sync = async () => {
      if (!mounted || !Number.isFinite(audio.duration)) return;
      const progress = Math.max(0, (performance.now() - started) / duration);
      if (progress >= 1) return;
      audio.currentTime = audio.duration * progress;
      audio.playbackRate = audio.duration * 1000 / duration;
      try {
        await audio.play();
      } catch (error) {
        if (mounted && error.name === 'NotAllowedError') {
          audio.muted = true;
          setMuted(true);
          audio.play().catch(() => {});
        }
      }
    };

    if (audio.readyState >= 1) sync();
    else audio.addEventListener('loadedmetadata', sync, { once: true });
    return () => {
      mounted = false;
      audio.removeEventListener('loadedmetadata', sync);
      audio.pause();
    };
  }, [sound, playing, started, duration]);

  /** 玩家主动切换音效，当场及后续技能共用选择。 */
  const toggleSound = () => {
    const audio = player.current;
    if (!audio) return;
    preferMuted = !audio.muted;
    audio.muted = preferMuted;
    setMuted(preferMuted);
    if (!preferMuted && audio.paused) {
      if (Number.isFinite(audio.duration)) audio.currentTime = Math.min(audio.duration, (performance.now() - started) * audio.duration / duration);
      audio.play().catch(() => {});
    }
  };

  return (
    <section className="board-skill" ref={stage} style={{ '--skill-ink': shot.color }}
      aria-label={`${side}${shot.name}施放${skill.name}，目标${receivingSide}${recipient}`}>
      <div className="board-skill__tags" aria-hidden="true">
        <span className="board-skill__tag board-skill__source">{side} · {shot.name}{shot.name !== skill.name && ` · ${skill.name}`}{skill.uses > 1 && ` ${skill.use}/${skill.uses}`}</span>
        <span className="board-skill__tag board-skill__target">{recipient} · {media.word}</span>
      </div>
      <span className="board-skill__spoken" role="status">{side}{shot.name}施放{skill.name}，目标{receivingSide}{recipient}</span>
      {playing && sound && <audio ref={player} src={sound} preload="auto" aria-label={`${skill.name}即梦原声`} />}
      {cast.still === null && <div className="board-skill__controls">
        {playing && sound && <button type="button" onClick={toggleSound}>{muted ? '开启声音' : '静音'}</button>}
        {onSkip && <button type="button" onClick={onSkip}>略过演出</button>}
      </div>}
    </section>
  );
}

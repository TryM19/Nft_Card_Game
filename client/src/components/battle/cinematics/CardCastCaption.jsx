/** 实时 CG 的卷首。使用已审核的卡图，标明施放方和实际动作，整段可略过。 */
import React from 'react';

import CardFace from '../../CardFace';
import SkillCastLabels from './SkillCastLabels';
import './cardCinematics.css';

/** 卷首避开法阵中心，触屏也可直接操作场内小人。 */
const CardCastCaption = ({ cast, onSkip, myKind, theirKind }) => {
  if (!cast) return null;
  if (cast.media) return <SkillCastLabels key={cast.key} cast={cast} onSkip={onSkip} myKind={myKind} theirKind={theirKind} />;
  const { shot, duration, count, index, still, reduced } = cast;
  const owner = shot.side === 'me' ? '我方' : '对方';

  return (
    <div className="card-cinema" data-cast={shot.form} style={{ '--cast-ink': shot.ink, '--cast-color': shot.color,
      '--cast-light': shot.light, '--cast-time': `${duration}ms` }}>
      <div key={cast.key} className={`card-cinema__scroll${still !== null || reduced ? ' is-still' : ''}`}>
        <div className="card-cinema__painting" aria-hidden="true">
          <CardFace cardId={shot.id} name={shot.name} metadataCID={shot.metadataCID} />
        </div>
        <div className="card-cinema__words" role="status" aria-live="polite" aria-atomic="true">
          <small>{owner}出牌{count > 1 && <span> {index + 1} / {count}</span>}</small>
          <strong>{shot.activation?.name ?? shot.name}</strong>
          <span>{shot.assist != null ? '辅助 · ' : ''}{shot.target.label}</span>
        </div>
        {onSkip && <button type="button" className="card-cinema__skip" onClick={onSkip}>略过演出</button>}
      </div>
    </div>
  );
};

export default CardCastCaption;

/**
 * 出牌那一栏（UI 重构 3.2，2026-11-10，docs/UI重构-进度.md）：宽屏在画面右边，窄屏在底部抽屉里。从上到下：
 *   - 这回合的出牌：法阵里有牌时是出牌面板（components/PlayPanel，每张牌分点数、选技能次数）；
 *     没牌时是三步操作说明；盖了牌是一张小笺，写着盖的是什么
 *   - 亮牌 / 推进时的说明、错过亮牌期的警告（链上对局才有）
 *   - 最下面一排：「本回合不出牌」、法力珠、主按钮（hud/SealDock）
 * （「对局中别离开这个页面…」「训练局不上链…」那行小字原来和回合状态写在一块，现在挂在回合轴下面，见 hud/BattleHud）
 * 原来这些是对战页右边一栏里的几块黑底文字（page/Battle.jsx 的 panel）；什么时候显示什么、按钮什么时候能点，条件都没变，
 * 只是「盖牌」「亮牌」「推进」三个按钮合成了一个主按钮（同一时间本来也只会出现一个）。
 */
import React, { useContext } from 'react';

import PlayPanel from '../../PlayPanel';
import SealDock from './SealDock';
import { IconArray, IconMouse } from './icons';
import { SceneContext } from './theme';
import { checkPlays, defenseRestoreOf } from '../../../chain/move';

/**
 * 法阵里还没牌时的操作说明：三步（走路、拿牌、放进法阵），下面一行补充。
 * 说的事和原来出牌面板里那一长句一样，拆成了步骤
 */
const HowToPlay = () => (
  <section className="hud-board hud-howto" aria-label="怎么出牌">
    <ol className="hud-howto__steps">
      <li>
        <IconMouse button="right" />
        <span>右键点地面，小人走过去</span>
      </li>
      <li>
        <IconMouse button="both" />
        <span>点一张手牌（左键、右键都行），小人去拿</span>
      </li>
      <li>
        <IconArray />
        <span>拿着牌走进中间的法阵（或左键点法阵）放下，最多 3 张</span>
      </li>
    </ol>
    <p className="hud-howto__more">
      放下的牌会出现在这里分点数。法阵里的牌就是这回合出的牌，到时间会自动盖牌；也可以直接「本回合不出牌」。
    </p>
  </section>
);

/**
 * active：对局在进行；compact：是不是在窄屏的抽屉里；
 * player、timeoutLimit、startHp：我 { name, hp, mana, effects, timeouts, boxRef }、连续超时的上限、开局 HP
 *   （11-11 起我的玉璧和 Mana、主按钮排在一起，原样交给 hud/SealDock）；
 * plays / setPlays、slots、catalog、config、mana、effects、round：出牌草稿和检查它要的东西（和 PlayPanel 一样）；
 * canCommit：现在能不能盖牌；busy：正在发的交易（'' / commit / reveal / settle / forfeit）；
 * committed / revealed：我这回合盖了牌没有、亮了牌没有；committedText：盖了牌以后那张小笺上的话；
 * needReveal / canSettle：现在要不要手动亮牌、能不能推进；missedMyReveal：我错过了亮牌期；
 * onCommit(plays)、onReveal()、onSettle()：盖牌（空的是本回合不出牌）、亮牌、推进；
 * autoCommitLeft：盖牌期还剩几秒时会自动盖牌（写提示用）
 */
const ContractDesk = ({
  active, compact, player, timeoutLimit, startHp,
  plays, setPlays, slots, catalog, config, mana, effects, round,
  canCommit, busy, committed, revealed, committedText,
  needReveal, canSettle, missedMyReveal,
  onCommit, onReveal, onSettle, autoCommitLeft,
}) => {
  const { terms } = useContext(SceneContext);
  // 盖牌前才能改出牌（和原来显示出牌面板的条件一样）；出牌合不合法在这里算一次，面板和主按钮用同一份
  const editable = active && !committed;

  const check = editable
    ? checkPlays({
      plays,
      slots,
      cardTypes: catalog.cardTypes,
      skills: catalog.skills,
      elements: catalog.elements,
      mana,
      effects,
      round,
      config,
    })
    : null;

  const drafting = editable && plays.length > 0;
  const cost = drafting && check.ok ? check.cost : 0;

  const restore = drafting
    ? plays.reduce((sum, play) => sum + defenseRestoreOf(play, catalog.cardTypes[slots[play.slot].cardId]), 0)
    : 0;

  // 主按钮现在是什么：亮牌 / 推进进行中 → 手动亮牌 → 手动推进 → 已经盖了 → 盖牌进行中 → 盖牌（能点或不能点）
  let seal = { kind: 'idle', label: terms.commit };

  if (active && busy === 'reveal') {
    seal = { kind: 'busy', label: '亮牌', sub: '钱包里确认' };
  } else if (active && busy === 'settle') {
    seal = { kind: 'busy', label: '推进', sub: '钱包里确认' };
  } else if (active && !busy && needReveal) {
    seal = { kind: 'ready', label: '亮牌', sub: '手动亮牌', onClick: onReveal };
  } else if (active && !busy && canSettle) {
    seal = { kind: 'ready', label: '推进', sub: '结算这回合', onClick: onSettle };
  } else if (active && committed) {
    seal = { kind: 'sealed', label: revealed ? terms.revealed : terms.committed };
  } else if (active && busy === 'commit') {
    seal = { kind: 'busy', label: terms.commit, sub: '进行中…' };
  } else if (active) {
    // 不能点的原因写在悬停说明里
    let reason = '';

    if (!canCommit) reason = '盖牌期过了，等下一回合';
    else if (plays.length === 0) reason = '法阵里还没有牌：先让小人把手牌放进法阵';
    else if (!check.ok) reason = check.problem;

    seal = {
      kind: reason ? 'disabled' : 'ready',
      label: terms.commit,
      sub: plays.length ? `出这 ${plays.length} 张` : '',
      title: reason,
      onClick: () => onCommit(plays),
    };
  }

  // 「本回合不出牌」：盖牌前一直在，盖牌期过了、正在盖牌时点不了
  const pass = editable
    ? { disabled: !canCommit || busy === 'commit', onClick: () => onCommit([]) }
    : null;

  return (
    <>
      {/* 这回合的出牌：面板 / 操作说明 / 盖牌期过了 */}
      {drafting && (
        <PlayPanel
          plays={plays}
          setPlays={setPlays}
          slots={slots}
          catalog={catalog}
          config={config}
          mana={mana}
          effects={effects}
          round={round}
          check={check}
          autoCommitLeft={autoCommitLeft}
        />
      )}
      {editable && !drafting && canCommit && <HowToPlay />}
      {editable && !drafting && !canCommit && <p className="hud-slip">盖牌期过了，等下一回合。</p>}

      {/* 盖了牌：写着盖的是什么（这个浏览器里没有出牌记录时是警告） */}
      {active && committed && <p className="hud-slip hud-slip--sealed" data-stamp={terms.stamp}>{committedText}</p>}

      {/* 问题集第 5 条：只有自己盖了没亮，亮牌期过了，等对方推进 */}
      {missedMyReveal && (
        <p className="hud-slip hud-slip--warn">你没在亮牌期内亮牌，这局会判「盖了牌不亮」负（等对方推进）。</p>
      )}

      {/* 自动亮牌 / 推进进行中 */}
      {active && busy === 'reveal' && <p className="hud-slip">正在亮牌，请在钱包里确认…</p>}
      {active && busy === 'settle' && <p className="hud-slip">期限过了，正在推进，请在钱包里确认…</p>}

      <SealDock
        seal={seal}
        pass={pass}
        player={player}
        timeoutLimit={timeoutLimit}
        startHp={startHp}
        cost={cost}
        restore={restore}
        compact={compact}
      />
    </>
  );
};

export default ContractDesk;

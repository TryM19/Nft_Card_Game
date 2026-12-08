/**
 * 出牌面板（对战改造第 4 步）：本回合要出的牌（最多 3 张，小人放进法阵的那几张），
 * 每张分多少原生值到攻击 / 防御、每个技能用几次；按规则合约同样的规则预先检查（chain/move.js 的 checkPlays），
 * 显示 Mana 消耗和全防御会回多少，不合法时写明原因（不合法就盖不了牌）。
 * 五行玩法第 3 步（11-02）：规则合约 v2 的对局，每张牌先选「攻击」「防御」或「辅助」再填点数（一张牌只能攻或防）；
 * 辅助要选辅助哪张（属性要相生，点数自动跟主牌同一个动作）；每张牌显示属性、预计攻防和克制提示。v1 的对局照旧。
 * 11-10（UI 重构 3.2，docs/UI重构-进度.md）：外观换成仙山那一版的黑漆金线板；改的是样子，出牌的逻辑没动：
 *   - 「盖牌」「本回合不出牌」两个按钮挪到面板下面的主按钮那一排（hud/SealDock），这里不再画按钮，所以不再收 canCommit、busy、onCommit
 *   - 法阵里没牌时的操作说明挪到 hud/ContractDesk（没牌时不画这个面板）
 *   - 出牌合不合法的检查可以由外面算好传进来（check，主按钮也要用同一份）；没传就和原来一样自己算
 *   - 加减按钮、移出按钮换成画的图标；属性角标换成场景颜色的圆牌（ElementBadge）
 */
import React from 'react';

import CardFace from './CardFace';
import ElementBadge from './ElementBadge';
import { IconMinus, IconPlus } from './battle/hud/icons';
import { describeEffect } from '../chain/effects';
import { formatNumber } from '../chain/format';
import {
  BASE_PLAY_COST, checkPlays, defenseRestoreOf, isSupport, MAX_PLAYS_PER_ROUND, previewPlays, syncSupports,
} from '../chain/move';
import { counteredBy, counterTargets, generationOf, timesText } from '../chain/wuxing';

/** 加减按钮夹着一个数字：value 在 [min, max] 里变化；label 是这个数叫什么（读屏用，比如「点数」） */
const Stepper = ({ value, min, max, onChange, label }) => (
  <span className="hud-stepper">
    <button
      type="button"
      className="hud-stepper__button"
      aria-label={`${label}减 1`}
      disabled={value <= min}
      onClick={() => onChange(value - 1)}
    >
      <IconMinus />
    </button>
    <span className="hud-stepper__value">{value}</span>
    <button
      type="button"
      className="hud-stepper__button"
      aria-label={`${label}加 1`}
      disabled={value >= max}
      onClick={() => onChange(value + 1)}
    >
      <IconPlus />
    </button>
  </span>
);

/** v2 的动作按钮：攻击 / 防御 / 辅助，三个排成一条，选中的那格是一块玉；disabled 的按钮 title 写原因 */
const ActionButton = ({ label, active, disabled, title, onClick }) => (
  <button
    type="button"
    title={title}
    disabled={disabled}
    aria-pressed={active}
    onClick={onClick}
    className={`hud-segment__button ${active ? 'is-active' : ''}`}
  >
    {label}
  </button>
);

/**
 * plays / setPlays：本回合要出的牌；slots：我这局的 8 张牌；catalog：卡种、技能、属性；config：这局的规则配置；
 * mana、effects、round：本回合开始时我的 Mana 和身上的效果；
 * check：外面算好的出牌检查（checkPlays 的结果，11-10 加；不传就自己算）；
 * autoCommitLeft：盖牌期还剩几秒时对战页会自动盖牌（11-06，只用来写提示；不传就不写）
 */
const PlayPanel = ({
  plays,
  setPlays,
  slots,
  catalog,
  config,
  mana,
  effects,
  round,
  check: givenCheck,
  autoCommitLeft,
}) => {
  const v2 = (config?.version ?? 1) >= 2;

  const check = givenCheck ?? checkPlays({
    plays,
    slots,
    cardTypes: catalog.cardTypes,
    skills: catalog.skills,
    elements: catalog.elements,
    mana,
    effects,
    round,
    config,
  });

  const restore = plays.reduce(
    (sum, play) => sum + defenseRestoreOf(play, catalog.cardTypes[slots[play.slot].cardId]),
    0,
  );

  const preview = v2 ? previewPlays({ plays, slots, cardTypes: catalog.cardTypes, config }) : [];
  const supportMax = config?.settings?.supportMax ?? 0;

  /** 换一份新的出牌草稿：辅助牌的点数自动跟主牌的动作走（v1 没有辅助，不受影响） */
  const commitDraft = (next) => setPlays(syncSupports(next));

  // 改第 index 张要出的牌的某些字段
  const update = (index, changes) => (
    commitDraft(plays.map((play, i) => (i === index ? { ...play, ...changes } : play)))
  );

  // 改第 index 张牌第 k 个技能用的次数
  const setUses = (index, k, uses) => {
    const skillUses = [...plays[index].skillUses];
    skillUses[k] = uses;
    update(index, { skillUses });
  };

  // 技能编号 → 名字
  const skillName = (skillId) => catalog.skills[skillId]?.name ?? `技能 #${skillId}`;
  // 属性编号 → 名字
  const elementName = (elementId) => catalog.elements[elementId] ?? `属性 #${elementId}`;
  // 一张草稿牌的卡种
  const cardTypeOf = (play) => catalog.cardTypes[slots[play.slot].cardId];

  // 技能在这局的效果说明（按开局时的配置版本）
  const skillEffectText = (skillId) => {
    const list = config?.skillEffects[skillId];
    if (!list) return '';
    return list.length ? list.map(describeEffect).join('；') : '这一版规则里没有效果';
  };

  /** v2：这张牌能辅助草稿里的哪些牌（别的、不是辅助、被它的属性「生」的） */
  const supportCandidates = (play) => plays.filter((other) => other !== play
    && !isSupport(other)
    && generationOf(config, cardTypeOf(play).elementId, cardTypeOf(other).elementId) > 0);

  /** v2：把第 index 张牌改成攻击 / 防御 / 辅助（点数不变；改成辅助时辅助第一张能辅助的牌，点数不超过上限） */
  const setAction = (index, action) => {
    const play = plays[index];
    const points = play.attack + play.defense;
    if (action === 'attack') update(index, { attack: points, defense: 0, supportSlot: null });
    if (action === 'defense') update(index, { attack: 0, defense: points, supportSlot: null });

    if (action === 'support') {
      const capped = Math.min(points, supportMax);
      update(index, { supportSlot: supportCandidates(play)[0].slot, attack: capped, defense: 0 });
    }
  };

  /** v2：改第 index 张牌的点数（填在它现在的动作里） */
  const setPoints = (index, value) => {
    const play = plays[index];
    update(index, play.attack > 0 ? { attack: value } : { defense: value });
  };

  /** v2：克制提示：进攻的牌克制谁、防御的牌怕谁（只看克制表，对方出什么要亮牌才知道） */
  const counterHint = (play) => {
    const { elementId } = cardTypeOf(play);

    if (play.attack > 0) {
      const targets = counterTargets(config, elementId);
      if (!targets.length) return '';
      return `对方用${targets.map((item) => elementName(item.elementId)).join('、')}牌防御时：攻击 ×${timesText(100 + targets[0].attackBonus)}，那张牌防御 ×${timesText(100 - targets[0].defenseCut)}`;
    }

    const attackers = counteredBy(config, elementId);
    if (!attackers.length) return '';
    return `对方用${attackers.map((item) => elementName(item.elementId)).join('、')}牌进攻时：这张防御 ×${timesText(100 - attackers[0].defenseCut)}，对方攻击 ×${timesText(100 + attackers[0].attackBonus)}`;
  };

  /** v2：一张牌的预计攻防这一行 */
  const previewText = (play, index) => {
    const info = preview[index];

    if (info.support) {
      const main = plays.find((item) => item.slot === play.supportSlot);
      return `辅助「${cardTypeOf(main).name}」${play.attack + play.defense} 点（一张最多 ${supportMax} 点），点数${main.attack > 0 ? '加到它的攻击上，' : ''}让它的倍率变大；自己不进攻、不防御、不回 Mana`;
    }

    const times = timesText(info.multiplier);

    if (play.attack > 0) {
      if (info.multiplier === 100) return `预计攻击 ${play.attack}`;
      return `预计攻击 (${play.attack} + ${info.extra}) × ${times} = ${formatNumber(info.attack)}`;
    }

    if (info.multiplier === 100) return `预计防御 ${play.defense}`;
    return `预计防御 ${play.defense} × ${times} = ${formatNumber(info.defense)}`;
  };

  return (
    <section className="hud-board hud-contract" aria-label="本回合出牌">
      <header className="hud-board__head">
        <h2 className="hud-board__title">本回合出牌</h2>
        <span className="hud-board__count">{plays.length} / {MAX_PLAYS_PER_ROUND}</span>
      </header>

      <div className="hud-contract__list hud-scroller">
        {plays.map((play, index) => {
          const slot = slots[play.slot];
          const cardType = catalog.cardTypes[slot.cardId];
          const spend = play.attack + play.defense;
          const bonus = config?.bonuses[slot.cardId];

          const playCost = BASE_PLAY_COST + cardType.extraPlayCost
            + play.skillUses.reduce((sum, uses, k) => sum + uses * (cardType.skills[k]?.manaCost ?? 0), 0);

          const support = isSupport(play);
          const candidates = v2 ? supportCandidates(play) : [];
          const hint = v2 && !support ? counterHint(play) : '';

          return (
            <article key={play.slot} className="hud-entry">
              {/* 卡面小图、卡名和属性、第几张和点数、移出 */}
              <div className="hud-entry__face">
                <CardFace
                  metadataCID={cardType.metadataCID}
                  cardId={slot.cardId}
                  name={cardType.name}
                  className="w-full"
                />
              </div>
              <div className="hud-entry__head">
                <h3 className="hud-entry__name">
                  {cardType.name}
                  {v2 && <ElementBadge name={elementName(cardType.elementId)} />}
                </h3>
                <button
                  type="button"
                  className="hud-entry__remove"
                  onClick={() => commitDraft(plays.filter((_, i) => i !== index))}
                >
                  移出
                </button>
                <p className="hud-entry__meta">第 {play.slot + 1} 张 · 剩 {slot.pointsLeft} 点原生值 · 这次分了 {spend} 点</p>
              </div>

              <div className="hud-entry__body">
                {v2 ? (
                  <>
                    {/* 攻击 / 防御 / 辅助，右边是点数 */}
                    <div className="hud-entry__row">
                      <div className="hud-segment" role="group" aria-label={`「${cardType.name}」这回合做什么`}>
                        <ActionButton
                          label="攻击"
                          active={!support && play.attack > 0}
                          onClick={() => setAction(index, 'attack')}
                        />
                        <ActionButton
                          label="防御"
                          active={!support && play.defense > 0}
                          onClick={() => setAction(index, 'defense')}
                        />
                        <ActionButton
                          label="辅助"
                          active={support}
                          disabled={!support && candidates.length === 0}
                          title={candidates.length ? '' : '法阵里要先有一张被它的属性「生」的牌（比如木生火）'}
                          onClick={() => setAction(index, 'support')}
                        />
                      </div>
                      <span className="hud-entry__points">
                        点数
                        <Stepper
                          label="点数"
                          value={spend}
                          min={1}
                          max={support ? Math.min(slot.pointsLeft, supportMax) : slot.pointsLeft}
                          onChange={(value) => setPoints(index, value)}
                        />
                      </span>
                    </div>

                    {support && (
                      <select
                        className="hud-select"
                        aria-label="辅助哪张牌"
                        value={play.supportSlot}
                        onChange={(e) => update(index, { supportSlot: Number(e.target.value) })}
                      >
                        {candidates.map((other) => (
                          <option key={other.slot} value={other.slot}>
                            辅助第 {other.slot + 1} 张「{cardTypeOf(other).name}」
                          </option>
                        ))}
                      </select>
                    )}

                    <p className="hud-entry__preview">{previewText(play, index)}</p>
                    {hint && <p className="hud-entry__hint">{hint}</p>}
                  </>
                ) : (
                  <div className="hud-entry__row">
                    <span className="hud-entry__points">
                      攻击
                      <Stepper
                        label="攻击"
                        value={play.attack}
                        min={0}
                        max={slot.pointsLeft - play.defense}
                        onChange={(value) => update(index, { attack: value })}
                      />
                    </span>
                    <span className="hud-entry__points">
                      防御
                      <Stepper
                        label="防御"
                        value={play.defense}
                        min={0}
                        max={slot.pointsLeft - play.attack}
                        onChange={(value) => update(index, { defense: value })}
                      />
                    </span>
                  </div>
                )}

                {/* 每个技能：用几次、还剩几次、每次几 Mana，下面是这局规则里的效果 */}
                {cardType.skills.map((skill, k) => {
                  const limit = Math.min(slot.usesLeft[k] ?? 0, skill.perRoundLimit || 255);

                  return (
                    <div key={skill.skillId} className="hud-skill">
                      <span className="hud-skill__name">{skillName(skill.skillId)}</span>
                      <Stepper
                        label={`${skillName(skill.skillId)}次数`}
                        value={play.skillUses[k] ?? 0}
                        min={0}
                        max={limit}
                        onChange={(value) => setUses(index, k, value)}
                      />
                      <span className="hud-skill__info">
                        剩 {slot.usesLeft[k] ?? 0} 次 · 每次 {skill.manaCost} Mana{skill.manaRestore ? ` · 全防御时每次多回 ${skill.manaRestore}` : ''}{skill.perRoundLimit ? ` · 每回合最多 ${skill.perRoundLimit} 次` : ''}
                      </span>
                      <span className="hud-skill__effect">{skillEffectText(skill.skillId)}</span>
                    </div>
                  );
                })}

                <p className="hud-entry__cost">
                  这张要 {playCost} Mana
                  {defenseRestoreOf(play, cardType) ? `，只分了防御，回 ${defenseRestoreOf(play, cardType)} Mana` : ''}
                  {bonus && (bonus.hp || bonus.mana || bonus.attack || bonus.defense)
                    ? `；出牌加成：${[bonus.hp && `HP ${bonus.hp}`, bonus.mana && `Mana ${bonus.mana}`, bonus.attack && `攻击 ${bonus.attack}`, bonus.defense && `防御 ${bonus.defense}`].filter(Boolean).join('、')}`
                    : ''}
                </p>
              </div>
            </article>
          );
        })}
      </div>

      {/* 这回合一共花多少 Mana；不合法的原因；到时间自动盖牌的说明 */}
      <footer className="hud-contract__sum">
        <p>
          本回合消耗 <b>{check.ok ? check.cost : '—'}</b> Mana（现在 {mana}）{check.ok && plays.length ? `，出完剩 ${mana - check.cost}` : ''}{restore ? `，全防御的牌回 ${restore}` : ''}
        </p>
        {!check.ok && <p className="hud-contract__problem">{check.problem}</p>}

        {/* 11-06：法阵里的牌到时间会自动盖（对战页做），主按钮只是想提前出的时候点 */}
        {autoCommitLeft > 0 && plays.length > 0 && (
          <p className="hud-contract__auto">
            不点也行：盖牌期剩 {autoCommitLeft} 秒时，会按法阵里的牌自动盖牌（链上对局要在钱包里确认）。
          </p>
        )}
      </footer>
    </section>
  );
};

export default PlayPanel;

/**
 * 对战页的界面（UI 重构 3.2，2026-11-10，docs/UI重构-进度.md）：叠在 3D 战场上面的那一层，按仙山那一版的布局排（用户 11-09 选的）：
 *   - 上面一排：左上是我的血量玉璧和名字牌，正中是回合轴，右上是对方的
 *   - 宽屏左边一栏：三块竖着的挂牌「战报」「五行」「规则」，点一块在旁边打开那一页（上回合结果 / 五行相生相克 / 规则、换场景、认输），
 *     再点一下收起；一次只开一页，默认开着「战报」（还没有结算过的回合时什么都不显示）
 *   - 宽屏右边一栏：出牌面板，最下面是「本回合不出牌」、法力珠、主按钮（hud/ContractDesk）
 *   - 窄屏、很矮的屏：左下角「规则」、右下角「废弃区」（触屏才有）「出牌面板」三个按钮，点开是底部抽屉
 *   - 提示条挂在回合轴下面
 * 这个组件只管怎么画，对局的状态、能不能盖牌这些都是对战页（page/Battle.jsx）算好传进来的；
 * 原来这一层直接写在对战页里（左上对手、左下我、右边一栏），3.2 换布局时拆了出来，开发用的预览页也能用假数据画它。
 * 材质的颜色从场景来（hud/theme.js 写成 CSS 变量），样式在 hud.css。不依赖 three.js。
 */
import React, { useState } from 'react';

import './hud.css';
import ContractDesk from './ContractDesk';
import HudToast from './HudToast';
import RoundScroll from './RoundScroll';
import { hudVars, SceneContext } from './theme';
import CardDetail from '../CardDetail';
import DiscardList from '../DiscardList';
import GameInfo from '../../GameInfo';
import PlayerInfo from '../../PlayerInfo';
import RoundResult from '../../RoundResult';
import WuxingChart from '../../WuxingChart';

/**
 * 左边的一块挂牌：竖着写两个字，开着的那块换成玉色。
 * label：牌上的字；open：是不是开着；disabled、title：点不了和原因；onClick：点了开 / 收
 */
const RailTab = ({ label, open, disabled, title, onClick }) => (
  <button
    type="button"
    className={`hud-tab ${open ? 'is-open' : ''}`}
    aria-expanded={open}
    disabled={disabled}
    title={title}
    onClick={onClick}
  >
    {label}
  </button>
);

/**
 * 叠在 3D 战场上面的那一层界面。
 * scene：这局用的场景；layout：hud/layout.js 的 hudLayout 算出来的排法；touchDevice：是不是触屏（窄屏时才有「废弃区」按钮）
 * matchName、round、phase、countdown、phaseTotal、urgent：对局的名字、第几回合、阶段、还剩几秒、这个阶段一共几秒、是不是最后几秒
 * active：对局在进行；training：是不是训练局
 * me / them：{ name, hp, mana, effects, timeouts, status, boxRef }（status 是这回合的状态：已亮牌 / 已盖牌 / 还没盖牌）
 * timeoutLimit、startHp：连续超时的上限、这局的开局 HP
 * desk：出牌那一栏要的东西（见 hud/ContractDesk；这里不看里面，原样传下去）
 * report：{ log, seat, names, decks } 上回合结果要的东西；discard：{ mySlots, theirSlots, theirName, usedUpCount } 窄屏废弃区要的
 * drawer、onToggleDrawer(name)：窄屏底部开着哪个抽屉（'' / panel / discard / menu）、开关它
 * onForfeit、forfeiting：认输（对局结束了不传）、认输进行中；alert：{ type, message } 要显示的提示，没有是 null
 * detail：{ slot, index, owner, skillIntros, style } 要显示放大说明的那张牌和放在哪，没有是 null（11-11）
 * 11-11（用户：把玩家自己的属性放到右下角，和 Mana 放一起）：宽屏时我的玉璧、名字、效果不在左上角了，
 *   和 Mana、主按钮一起在右下角（hud/SealDock）；左上角只剩三块挂牌。窄屏上面一排还是我、回合轴、对方
 */
const HudLayer = ({
  scene, layout, touchDevice,
  matchName, round, phase, countdown, phaseTotal, urgent, active, training,
  me, them, timeoutLimit, startHp,
  desk, report, discard, drawer, onToggleDrawer, onForfeit, forfeiting, alert, detail,
}) => {
  const [pane, setPane] = useState('report'); // 宽屏左边开着哪一页：report / wuxing / rules，都收起是 ''
  const { compact, em, column, margin } = layout;
  const hasResult = report.log.some((entry) => entry.result);
  const hasWuxing = (desk.config?.version ?? 1) >= 2; // 五行小图只有规则合约 v2 的对局有（和原来一样）

  const style = {
    ...hudVars(scene),
    fontSize: em,
    '--hud-column': `${column}px`,
    '--hud-margin': `${margin}px`,
  };

  /** 点左边的一块挂牌：开着就收起，没开就打开它（别的收起） */
  const togglePane = (name) => setPane((current) => (current === name ? '' : name));

  // 几块内容宽屏、窄屏都要用，先摆好
  const myPlaque = (
    <PlayerInfo
      nickname={me.name}
      hp={me.hp}
      mana={me.mana}
      effects={me.effects}
      timeouts={me.timeouts}
      timeoutLimit={timeoutLimit}
      isMe
      boxRef={me.boxRef}
      startHp={startHp}
      compact={compact}
      showMana={compact}
    />
  );

  const theirPlaque = (
    <PlayerInfo
      nickname={them.name}
      hp={them.hp}
      mana={them.mana}
      effects={them.effects}
      timeouts={them.timeouts}
      timeoutLimit={timeoutLimit}
      boxRef={them.boxRef}
      startHp={startHp}
      compact={compact}
    />
  );

  const scroll = (
    <RoundScroll
      round={round}
      phase={phase}
      countdown={countdown}
      total={phaseTotal}
      urgent={urgent}
      myStatus={me.status}
      theirStatus={them.status}
      stamp={scene.terms.stamp}
      matchName={matchName}
      compact={compact}
    />
  );

  const contract = (
    <ContractDesk
      active={active}
      compact={compact}
      player={me}
      timeoutLimit={timeoutLimit}
      startHp={startHp}
      {...desk}
    />
  );

  // 回合轴下面的一行小字（窄屏放不下，只在宽屏写）：链上对局提醒别离开页面（问题集第 4 条：自动亮牌、推进也要在钱包里确认，
  // 人不在就会错过亮牌期）；训练局换一句说明（11-06）。原来和回合、阶段写在同一块里，文字没改
  const caption = training
    ? '训练局不上链：盖牌不用钱包确认，双方都盖了马上结算，不影响你的卡和 02。'
    : '对局中别离开这个页面：自动亮牌、推进也要在钱包里确认，错过亮牌期会被判负。';

  const result = (
    <RoundResult
      log={report.log}
      seat={report.seat}
      names={report.names}
      decks={report.decks}
      catalog={desk.catalog}
      config={desk.config}
    />
  );

  const wuxing = hasWuxing ? <WuxingChart config={desk.config} catalog={desk.catalog} /> : null;
  const rules = <GameInfo onForfeit={onForfeit} forfeiting={forfeiting} matchName={matchName} />;

  return (
    <div className={`hud ${compact ? 'is-compact' : 'is-wide'}`} data-scene={scene.id} style={style}>
      {!compact && (
        <>
          {/* 左边一栏：三块挂牌和开着的那一页。11-11（用户：我自己的属性放到右下角和 Mana 一起）：这里不再放我的玉璧 */}
          <aside className="hud-left">
            <div className="hud-left__tools">
              <nav className="hud-rail" aria-label="对局信息">
                <RailTab
                  label="战报"
                  open={pane === 'report'}
                  disabled={!hasResult}
                  title={hasResult ? '上回合结果' : '还没有结算过的回合'}
                  onClick={() => togglePane('report')}
                />
                {hasWuxing && (
                  <RailTab label="五行" open={pane === 'wuxing'} title="五行相生相克" onClick={() => togglePane('wuxing')} />
                )}
                <RailTab label="规则" open={pane === 'rules'} title="游戏规则、换场景、认输" onClick={() => togglePane('rules')} />
              </nav>

              <div className="hud-left__pane">
                {pane === 'report' && result}
                {pane === 'wuxing' && wuxing}
                {pane === 'rules' && rules}
              </div>
            </div>
          </aside>

          {/* 顶上正中：回合轴，下面挂一行小字 */}
          {scroll}
          {active && <p className="hud-caption">{caption}</p>}

          {/* 右边一栏：对方的玉璧和名字牌，下面是出牌面板、主按钮 */}
          <aside className="hud-right">
            {theirPlaque}
            <div className="hud-right__desk">{contract}</div>
          </aside>
        </>
      )}

      {compact && (
        <>
          {/* 窄屏：上面一排是我、回合轴、对方 */}
          <div className="hud-top">
            {myPlaque}
            {scroll}
            {theirPlaque}
          </div>

          {/* 左下角「规则」，右下角「废弃区」（触屏才有，电脑上看场地上的废弃区）和「出牌面板」 */}
          <div className="hud-bar hud-bar--left">
            <button type="button" className="hud-button" onClick={() => onToggleDrawer('menu')}>
              {drawer === 'menu' ? '收起规则' : '规则'}
            </button>
          </div>
          <div className="hud-bar hud-bar--right">
            {touchDevice && (
              <button type="button" className="hud-button" onClick={() => onToggleDrawer('discard')}>
                {drawer === 'discard' ? '收起废弃区' : `废弃区（${discard.usedUpCount}）`}
              </button>
            )}
            <button type="button" className="hud-button hud-button--main" onClick={() => onToggleDrawer('panel')}>
              {drawer === 'panel' ? '收起面板' : `出牌面板${desk.plays.length ? `（${desk.plays.length}）` : ''}`}
            </button>
          </div>

          {/* 底部抽屉：一次只开一个；底下留出按钮的高度（触屏多一个按钮，多留一些） */}
          {drawer && (
            <div className={`hud-drawer hud-scroller ${touchDevice ? 'is-touch' : ''}`}>
              {drawer === 'panel' && (
                <>
                  {contract}
                  {wuxing}
                  {result}
                </>
              )}
              {drawer === 'discard' && (
                <DiscardList
                  mySlots={discard.mySlots}
                  theirSlots={discard.theirSlots}
                  theirName={discard.theirName}
                  catalog={desk.catalog}
                />
              )}
              {drawer === 'menu' && rules}
            </div>
          )}
        </>
      )}

      {/* 放大的卡牌说明（11-11 起也画在这一层里，用同一套材质）：鼠标指着的牌，没有就看小人拿着、要去拿的那张 */}
      {detail && (
        <CardDetail
          slot={detail.slot}
          index={detail.index}
          owner={detail.owner}
          catalog={desk.catalog}
          skillIntros={detail.skillIntros}
          style={detail.style}
        />
      )}

      {alert && <HudToast type={alert.type} message={alert.message} />}
    </div>
  );
};

/**
 * 对战页的界面：把这局用的场景交给里面的部件（属性圆牌、五行小图、主按钮上的字按场景来），再画上面那一层。
 * 参数见 HudLayer
 */
const BattleHud = (props) => (
  <SceneContext.Provider value={props.scene}>
    <HudLayer {...props} />
  </SceneContext.Provider>
);

export default BattleHud;

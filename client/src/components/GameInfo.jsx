/**
 * 游戏规则那一页：对局的名字、规则说明，下面两个按钮——换场景、认输。
 * 对战改造第 4 步（10-27）：「退出对局」从旧合约的 quitBattle 换成新对战合约的认输（forfeit），
 *   由对战页传进来 onForfeit（发交易）和 forfeiting（交易进行中）
 * 11-10（UI 重构 3.2，docs/UI重构-进度.md）：原来是画面右边一个紫色小方块按钮，点开一条毛玻璃侧边栏（教程的做法）；
 *   现在这个组件只管里面的内容，画成一块黑漆金线板，开关交给对战页界面（宽屏是左边的「规则」挂牌，窄屏是左下角的「规则」按钮）。
 *   按钮上的英文「Change Battleground」改成「换场景」（换战场页 11-09 起选的就是场景）；多写一行对局的名字（原来写在回合状态那块里）。
 */
import React from 'react';
import { useNavigate } from 'react-router-dom';

import { gameRules } from '../assets';

/**
 * onForfeit：认输（对局结束了就不传，不显示按钮）；forfeiting：认输的交易 / 请求进行中；matchName：对局的名字
 */
const GameInfo = ({ onForfeit, forfeiting, matchName }) => {
  const navigate = useNavigate();

  return (
    <section className="hud-board hud-rules" aria-label="游戏规则">
      <header className="hud-board__head">
        <h2 className="hud-board__title">游戏规则</h2>
        {matchName && <span className="hud-board__count">对局「{matchName}」</span>}
      </header>

      <ol className="hud-rules__list hud-scroller">
        {gameRules.map((rule) => (
          <li key={rule}>{rule}</li>
        ))}
      </ol>

      <footer className="hud-rules__actions">
        <button type="button" className="hud-button" onClick={() => navigate('/battleground')}>换场景</button>
        {onForfeit && (
          <button
            type="button"
            className="hud-button hud-button--danger"
            disabled={forfeiting}
            onClick={onForfeit}
          >
            {forfeiting ? '认输中…' : '认输'}
          </button>
        )}
      </footer>
    </section>
  );
};

export default GameInfo;

/**
 * 对局列表（对战改造第 3 步补充）：最新 50 局，新的在前。每局显示名称、状态、双方、携带的卡；
 * 进行中的再显示回合、盖牌 / 亮牌情况、超时次数、双方 HP / Mana / 剩下的牌、身上的效果；结束的显示胜者和原因。
 * 「推进」就是对战合约的 settle：期限过了没人动时，谁都能调（不用是管理员），超时的回合会被结算、不亮牌的会被判负，卡才能解锁。
 */
import { battleContractAt } from '../../chain/config';
import { describeActiveEffect } from '../../chain/effects';
import { formatTime, sameAddress, shortAddress, ZERO_ADDRESS } from '../../chain/format';
import { deckCounts, endReasonLabel, MATCH_STATUS, statusLabel } from '../../chain/matches';

const STATUS_COLORS = { 1: 'text-amber-400', 2: 'text-emerald-400', 3: 'text-siteWhite', 4: 'text-siteWhite' };
// settle 要等期限过了才能成功，钱包按旧的块时间估算会误判失败，所以直接给 gas 上限（最重的一回合结算约 110 万，只按实际用量收费）
const SETTLE_GAS = 3_000_000n;

/** 地址 → 「昵称（0x12…ab）」，不是注册玩家就只显示地址 */
const PlayerName = ({ data, account }) => {
  if (!account || account === ZERO_ADDRESS) return <span className="text-siteWhite">（等人加入）</span>;
  const player = data.players.find((item) => sameAddress(item.account, account));
  return <span title={account}>{player ? `${player.nickname}（${shortAddress(account)}）` : shortAddress(account)}</span>;
};

/** 一方带的卡：「火人 ×2、草人 ×2…」 */
const DeckText = ({ data, match, account }) => {
  const cardName = (id) => data.cardTypes.find((card) => card.id === id)?.name ?? `#${id}`;

  return (
    <span>{deckCounts(match, account).map(({ cardId, count }) => `${cardName(cardId)} ×${count}`).join('、')}</span>
  );
};

/** 进行中对局的回合信息：盖牌截止、谁盖了 / 亮了、超时次数 */
const RoundInfo = ({ match }) => {
  const seat = (i) => (
    `${match.committed[i] ? '已盖牌' : '没盖牌'}${match.revealed[i] ? '、已亮牌' : ''}${match.timeouts[i] ? `、连续超时 ${match.timeouts[i]} 次` : ''}`
  );

  return (
    <p className="text-xs text-siteWhite">
      第 {match.round} 回合 · 盖牌截止 {formatTime(match.commitDeadline)}
      {match.revealDeadline && ` · 亮牌截止 ${formatTime(match.revealDeadline)}`}
      {' '}· 玩家 1：{seat(0)}；玩家 2：{seat(1)}
    </p>
  );
};

/** 进行中对局里一方的数值：HP、Mana、剩下几张牌、身上的效果 */
const SideState = ({ side, label }) => (
  <p className="text-xs">
    <span className="text-siteWhite">{label}：</span>
    HP {side.hp} · Mana {side.mana} · 剩 {side.cardsLeft} 张牌
    {side.effects.length > 0 && (
      <span className="text-siteWhite"> · {side.effects.map(describeActiveEffect).join('；')}</span>
    )}
  </p>
);

/** 对局列表面板。canSend：钱包连着而且在对的网络上（推进不用管理员） */
const MatchesPanel = ({ data, canSend, tx }) => {
  if (!data.battle) return null;
  const battle = battleContractAt(data.battle.address);

  return (
    <section className="panel p-4 text-sm space-y-3">
      <div>
        <h2 className="font-semibold text-base">对局（{data.battle.matchCount}）</h2>
        <p className="text-xs text-siteWhite mt-1">
          最新 50 局，新的在前。「推进」：期限过了没人动时用（谁都能点），超时的回合会被结算、盖了牌不亮的会被判负，对局结束后卡才解锁。
        </p>
      </div>

      {data.matches.length === 0 ? <p className="text-siteWhite">还没有对局。</p> : (
        <ul className="space-y-3">
          {data.matches.map((match) => (
            <li key={match.id} className="border-t border-white/5 pt-2 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">#{match.id} {match.name}</span>
                <span className={STATUS_COLORS[match.status]}>{statusLabel(match.status)}</span>
                <span className="text-xs text-siteWhite">开房 {formatTime(match.createdAt)}</span>
                {match.status === MATCH_STATUS.ACTIVE && (
                  <button
                    type="button"
                    className="btn-ghost py-1 ml-auto"
                    disabled={!canSend || !!tx.pending}
                    onClick={() => tx.run(
                      `settle-${match.id}`,
                      'settle',
                      [BigInt(match.id)],
                      `对局 #${match.id} 已推进`,
                      battle,
                      { gas: SETTLE_GAS },
                    )}
                  >
                    {tx.pending === `settle-${match.id}` ? '处理中…' : '推进'}
                  </button>
                )}
              </div>
              <p className="text-xs">
                玩家 1：<PlayerName data={data} account={match.players[0]} />
                {' '}· 玩家 2：<PlayerName data={data} account={match.players[1]} />
              </p>
              <details className="text-xs">
                <summary className="cursor-pointer text-siteWhite">携带的卡</summary>
                <p>玩家 1：<DeckText data={data} match={match} account={match.players[0]} /></p>
                {match.players[1] !== ZERO_ADDRESS && (
                  <p>玩家 2：<DeckText data={data} match={match} account={match.players[1]} /></p>
                )}
              </details>
              {match.status === MATCH_STATUS.ACTIVE && (
                <>
                  <RoundInfo match={match} />
                  {match.state && (
                    <>
                      <SideState side={match.state.players[0]} label="玩家 1" />
                      <SideState side={match.state.players[1]} label="玩家 2" />
                    </>
                  )}
                </>
              )}
              {match.status === MATCH_STATUS.FINISHED && (
                <p className="text-xs">
                  {match.winner === ZERO_ADDRESS ? '平局' : <>胜者：<PlayerName data={data} account={match.winner} /></>}
                  <span className="text-siteWhite"> · {endReasonLabel(match.endReason)} · 第 {match.round} 回合 · 结束于 {formatTime(match.endedAt)}
                  </span>
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

export default MatchesPanel;

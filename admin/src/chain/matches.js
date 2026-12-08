/**
 * 对局的状态和结束原因（对战改造第 3 步补充）：和 web3/contracts/CardBattle.sol 的 Status、EndReason 一一对应。
 */

export const MATCH_STATUS = {
  WAITING: 1,
  ACTIVE: 2,
  FINISHED: 3,
  CANCELLED: 4,
};

const STATUS_LABELS = { 1: '等人加入', 2: '进行中', 3: '已结束', 4: '已取消' };
const END_REASON_LABELS = { 1: '按规则判定', 2: '连续超时', 3: '盖了牌不亮', 4: '认输' };

/** 状态编号 → 中文 */
export const statusLabel = (status) => STATUS_LABELS[status] ?? `未知状态 ${status}`;

/** 结束原因编号 → 中文 */
export const endReasonLabel = (reason) => END_REASON_LABELS[reason] ?? `未知原因 ${reason}`;

/** 对局还锁着卡吗（等人加入、进行中都锁） */
export const isLocking = (match) => match.status === MATCH_STATUS.WAITING || match.status === MATCH_STATUS.ACTIVE;

/** 一个玩家在一局里带的卡，按卡种合计：[{ cardId, count }]，按卡种编号排序 */
export const deckCounts = (match, account) => {
  const seat = match.players[0].toLowerCase() === account.toLowerCase() ? 0 : 1;
  const counts = new Map();
  match.decks[seat].forEach((cardId) => counts.set(cardId, (counts.get(cardId) ?? 0) + 1));
  return [...counts.entries()].sort((a, b) => a[0] - b[0]).map(([cardId, count]) => ({ cardId, count }));
};

/**
 * 对局的状态和结束原因（对战改造第 4 步）：和 web3/contracts/CardBattle.sol 的 Status、EndReason 一一对应。
 */
import { sameAddress } from './format';

export const MATCH_STATUS = {
  WAITING: 1,
  ACTIVE: 2,
  FINISHED: 3,
  CANCELLED: 4,
};

const STATUS_LABELS = { 1: '等人加入', 2: '进行中', 3: '已结束', 4: '已取消' };
const END_REASON_LABELS = { 1: '按规则判定', 2: '连续超时', 3: '盖了牌不亮', 4: '认输' };

export const COMMIT_WINDOW = 30; // 盖牌期（秒），和对战合约一样（10-30 从 15 改成 30）
export const REVEAL_WINDOW = 15; // 亮牌期（秒）
export const DECK_SIZE = 8; // 每人带几张

/** 状态编号 → 中文 */
export const statusLabel = (status) => STATUS_LABELS[status] ?? `未知状态 ${status}`;

/** 结束原因编号 → 中文 */
export const endReasonLabel = (reason) => END_REASON_LABELS[reason] ?? `未知原因 ${reason}`;

/** account 在这局的座位：0 = 开房的人，1 = 加入的人，不在这局是 -1 */
export const seatOf = (match, account) => {
  if (sameAddress(match.players[0], account)) return 0;
  if (sameAddress(match.players[1], account)) return 1;
  return -1;
};

/** 本回合的亮牌截止时间（秒），和对战合约的 revealDeadlineOf 一样：双方都盖了是第二个人盖牌 + 15 秒，否则是盖牌截止 + 15 秒 */
export const revealDeadlineOf = (match) => (match.revealDeadline || match.commitDeadline + REVEAL_WINDOW);

/** 盖牌期是不是结束了（和对战合约的 _commitPhaseOver 一样）：双方都盖了，或者盖牌截止时间过了。now 是秒 */
export const commitPhaseOver = (match, now) => (match.committed[0] && match.committed[1]) || now > match.commitDeadline;

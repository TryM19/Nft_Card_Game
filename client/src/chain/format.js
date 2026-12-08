/**
 * 小工具（对战改造第 4 步）：地址缩写和比较、零地址 / 零哈希、UTF-8 字节数、02 余额显示。
 */
import { formatEther } from 'viem';

/** 零地址（平局时 winner 是它；没登记对战合约时 battleContract 是它） */
export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

/** 32 字节的 0（还没盖牌时 commits 里是它） */
export const ZERO_HASH = `0x${'0'.repeat(64)}`;

/** 地址缩写成 0x1234…abcd */
export const shortAddress = (address) => (address ? `${address.slice(0, 6)}…${address.slice(-4)}` : '');

/** 两个地址是否相同（不区分大小写：钱包给的是全小写，合约读出来的是校验和格式） */
export const sameAddress = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** 文本的 UTF-8 字节数（合约按字节限制名字长度，一个汉字 3 字节） */
export const utf8Bytes = (text) => new TextEncoder().encode(text).length;

/**
 * HP、攻击、防御这类可能有小数的数（五行玩法 v2 的倍率乘出来直接用小数）→ 最多 2 位小数、去掉末尾的 0，比如 93.5、92.08、100。
 * 规则合约 v2 按万分之一记，默认数值下最多两位小数；万一有更多位，四舍五入到两位
 */
export const formatNumber = (value) => String(Math.round(value * 100) / 100);

/**
 * HP 的显示（11-03，问题集第 14 条）：被打到 0 以下时最少显示 0，其余和 formatNumber 一样。
 * 只改显示：合约里的 HP 照样可能是负数，胜负照合约判
 */
export const formatHp = (hp) => formatNumber(Math.max(0, hp));

/** 02 余额（wei，bigint）→ 最多 4 位小数的字符串，比如 0.0999 */
export const format02 = (wei) => {
  const [whole, fraction = ''] = formatEther(wei).split('.');
  const trimmed = fraction.slice(0, 4).replace(/0+$/, '');
  return trimmed ? `${whole}.${trimmed}` : whole;
};

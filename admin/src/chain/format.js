/**
 * 「链上卡牌」页面的小工具（链改造阶段 D）：地址缩写、UTF-8 字节数、时间格式。
 */

/** 地址缩写成 0x1234…abcd */
export const shortAddress = (address) => (address ? `${address.slice(0, 6)}…${address.slice(-4)}` : '');

/** 两个地址是否相同（不区分大小写） */
export const sameAddress = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** 零地址（没有待确认的继任者时 pendingOwner 是它） */
export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

/** 文本的 UTF-8 字节数（合约按字节限制名称长度，一个汉字 3 字节） */
export const utf8Bytes = (text) => new TextEncoder().encode(text).length;

/** 时间显示成本地的「年-月-日 时:分」 */
export const formatTime = (date) => date.toLocaleString('zh-CN', { hour12: false });

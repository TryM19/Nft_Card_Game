/**
 * 发合约交易（对战改造第 4 步，照搬后台 admin/src/chain/tx.js）：先模拟（会回滚就直接报错，不弹钱包）
 * → 钱包签名发送 → 等确认；合约的自定义错误翻成中文。
 *
 * 看时间的交易（盖牌、亮牌、推进）要传 options.gas：
 * 我们的链没交易就不出块，按 latest 模拟、以及钱包自己估算 gas 时，看到的是最后一个块的旧时间——
 *   「要等期限过了」的（推进、盖牌期过后单方亮牌）会误报「期限还没到」（进度文件 3.4）；
 *   「截止前才能交」的（盖牌、亮牌）会误判「还来得及」，真发出去按现在的时间执行就回滚（问题集第 1 条）。
 * 所以这类交易按 pending 模拟（10-27 实测 pending 看到的是现在的时间），并直接给 gas 上限，
 * 不让钱包估算（只按实际用掉的 gas 收费；上限会抬高发交易要的最低余额，见问题集第 2 条）。
 *
 * 三项调整第 2 步（11-03）：交易成功后记下这个地址刚和链交互过（chain/walletExpiry.js），钱包连接重新算 24 小时。
 */
import { BaseError, ContractFunctionRevertedError } from 'viem';

import { L1_CHAIN_NAME, publicClient } from './config';
import { walletErrorMessage } from './wallet';
import { markWalletActive } from './walletExpiry';

/** 卡牌合约 v2、对战合约里玩家会碰到的自定义错误 → 中文提示（args 是错误参数） */
const CONTRACT_ERRORS = {
  // 卡牌合约：注册
  InvalidName: () => '名字不能为空，最多 96 字节（约 32 个汉字）',
  AlreadyRegistered: () => '这个地址已经注册过了',
  NotRegisteredPlayer: () => '还没有注册成玩家',
  // 对战合约：开房、加入
  RulesNotSet: () => '对战合约还没有设置规则合约，请联系管理员',
  AlreadyInMatch: ([, matchId]) => `你已经在对局 #${matchId} 里了`,
  CardNotPlayable: ([cardId]) => `卡种 #${cardId} 现在不能上场`,
  NotEnoughCards: ([cardId, needed, owned]) => `卡种 #${cardId} 要带 ${needed} 张，你只有 ${owned} 张`,
  UnknownMatch: ([matchId]) => `对局 #${matchId} 不存在`,
  WrongStatus: () => '这局的状态已经变了（可能有人先加入了、已经开始或结束了），刷新看看',
  NotCreator: () => '只有开房的人能取消',
  CannotJoinOwnMatch: () => '不能加入自己开的房间',
  NotInMatch: () => '你不在这局里',
  // 对战合约：盖牌、亮牌、推进
  CommitClosed: () => '盖牌期已经过了',
  AlreadyCommitted: () => '这回合已经盖过牌了',
  EmptyCommit: () => '盖牌内容是空的',
  NothingToReveal: () => '没有要亮的牌（没盖牌，或者已经亮过了）',
  RevealNotOpen: () => '还不能亮牌：要等双方都盖了牌，或者盖牌期过了',
  RevealClosed: () => '亮牌期已经过了',
  CommitMismatch: () => '亮的牌和盖的牌对不上（浏览器里存的出牌记录不对）',
  NothingToSettle: () => '现在没有可以推进的：期限还没到，或者还在等人亮牌',
  // 卡池合约：领卡（三项调整第 5 步）
  TransfersDisabled: () => '卡池暂时关闭（管理员还没打开卡牌转让），现在领不了',
  ZeroAmount: () => '张数要大于 0',
  ExceedsClaimLimit: ([, claimed, limit]) => `这种卡你已经领了 ${claimed} 张，每人最多领 ${limit} 张`,
  NotEnoughInPool: ([, available]) => `卡池里只剩 ${available} 张了`,
};

/** 从发交易的错误里找出合约回滚的自定义错误名（没有就是空字符串） */
export const revertErrorName = (err) => {
  if (!(err instanceof BaseError)) return '';
  const reverted = err.walk((e) => e instanceof ContractFunctionRevertedError);
  return reverted?.data?.errorName ?? '';
};

/** 把发交易过程中的错误翻成中文：合约回滚（自定义错误）、网络不对、钱包拒绝、其它 */
export const txErrorMessage = (err) => {
  if (err instanceof BaseError) {
    const reverted = err.walk((e) => e instanceof ContractFunctionRevertedError);

    if (reverted) {
      const name = reverted.data?.errorName;
      const translate = name && CONTRACT_ERRORS[name];
      if (translate) return translate(reverted.data.args ?? []);
      return `合约拒绝了：${name || reverted.reason || reverted.shortMessage}`;
    }

    if (err.name === 'ChainMismatchError' || err.walk((e) => e.name === 'ChainMismatchError')) {
      return `钱包不在 ${L1_CHAIN_NAME} 上，请先切换网络`;
    }
  }

  return walletErrorMessage(err);
};

/**
 * 给看时间的交易定 gas 上限（对战改造第 4.5 步）：先按 latest 估算，能估出来就用「估算 × 1.5」（不少于 minimum），
 * 估不出来（按旧时间看会回滚）就用 fallback。
 * 用在亮牌、推进上：亮牌的用量跟这回合用了多少技能、挂了多少效果有关（实测 14 万 ~ 44 万，后台配多技能、多效果时更多），
 * 写死一个数要么不够、要么白白抬高发交易要的最低余额（问题集第 2 条）。双方都盖了牌时，亮牌这条路径不看「期限过没过」，
 * 按旧时间估算也是准的；只有对方没盖、盖牌期过后单方亮牌，或者推进，才估不出来，这时用 fallback
 */
export const gasLimitFor = async (walletClient, contract, functionName, args, { fallback, minimum = 0n }) => {
  try {
    const estimate = await publicClient.estimateContractGas({
      ...contract,
      functionName,
      args,
      account: walletClient.account,
    });

    const limit = (estimate * 3n) / 2n;
    return limit > minimum ? limit : minimum;
  } catch {
    return fallback;
  }
};

/**
 * 调合约的一个写函数（contract 是 { address, abi }）：模拟 → 钱包签名发送 → 等确认。成功返回回执。
 * 失败抛出 Error：message 是中文提示，errorName 是合约的自定义错误名（不是合约回滚时为空），页面可以按它决定要不要重试。
 * options.gas：看时间的交易传 gas 上限，这时按 pending 模拟、发送时带上这个上限（原因见文件开头）
 */
export const sendContractTx = async (walletClient, contract, functionName, args = [], options = {}) => {
  if (!walletClient) throw new Error('请先连接钱包');

  try {
    const { request } = await publicClient.simulateContract({
      ...contract,
      functionName,
      args,
      account: walletClient.account,
      ...(options.gas && { blockTag: 'pending' }),
    });

    const hash = await walletClient.writeContract(options.gas ? { ...request, gas: options.gas } : request);
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new Error(`交易上链了但执行失败（${hash}）`);
    markWalletActive(walletClient.account.address); // 发成功一笔交易，钱包连接重新算 24 小时（三项调整第 2 步）
    return receipt;
  } catch (err) {
    const wrapped = new Error(txErrorMessage(err));
    wrapped.errorName = revertErrorName(err);
    throw wrapped;
  }
};

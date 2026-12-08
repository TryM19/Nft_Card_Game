/**
 * 发合约交易（链改造阶段 D）：先模拟、再让钱包签名发送、最后等确认；合约的自定义错误翻成中文。
 * 对战改造（10-26）起也用来调对战合约、规则合约（sendContractTx 传合约）。
 */
import { BaseError, ContractFunctionRevertedError } from 'viem';

import { cardsContract, L1_CHAIN_NAME, publicClient } from './config';
import { walletErrorMessage } from './wallet';

/** 卡牌合约 v2、对战合约、规则合约的自定义错误 → 中文提示（args 是错误参数） */
const CONTRACT_ERRORS = {
  OwnableUnauthorizedAccount: () => '只有管理员才能做这个操作（当前钱包不是管理员）',
  InvalidName: () => '名称不能为空，最多 96 字节（约 32 个汉字）',
  DuplicateName: ([name]) => `名称「${name}」已经被用过了（名称逐字节比较，不能重复）`,
  DescriptionTooLong: () => '说明太长，最多 512 字节',
  AlreadyRegistered: () => '这个地址已经注册过了',
  NotRegisteredPlayer: ([account]) => `${account} 不是注册玩家`,
  MustNameSuccessor: () => '不能直接放弃管理员，必须先指定一位注册玩家做继任者',
  SuccessorIsCurrentAdmin: () => '继任者不能是当前管理员自己',
  TransfersDisabled: () => '玩家之间的转让还没打开',
  InvalidElement: ([id]) => `属性编号 ${id} 不存在`,
  InvalidSkill: ([id]) => `技能编号 ${id} 不存在`,
  DuplicateSkill: ([id]) => `技能编号 ${id} 重复了`,
  TooManySkills: () => '技能最多 5 个',
  InvalidNativePoints: ([value]) => `原生值 ${value} 不对，必须是 1 ~ 15`,
  InvalidMaxSupply: ([value]) => `发行上限 ${value} 不对，必须是 1 ~ 1,000,000`,
  InvalidMetadataCID: () => '元数据 CID 不能为空，最多 128 字节',
  UnknownCardType: ([id]) => `卡种编号 ${id} 不存在`,
  NotMintable: ([id]) => `卡种 ${id} 已经停止铸造`,
  ZeroAmount: () => '数量必须大于 0',
  ExceedsMaxSupply: ([id, max]) => `卡种 ${id} 超过发行上限 ${max}`,
  ERC1155InvalidReceiver: ([receiver]) => `${receiver} 不能接收卡牌`,
  // 卡牌合约 v2 新加的（对战改造）
  InvalidSkillUses: ([id]) => `技能 #${id} 的使用次数至少要 1`,
  InvalidPerRoundLimit: ([id]) => `技能 #${id} 的每回合上限不能超过使用次数`,
  InvalidManaFormula: () => 'Mana 回复公式不对：默认公式（编号 0）不能带参数，参数最多 4 个',
  InvalidBattleContract: ([address]) => `${address} 不是合约地址（没有代码）`,
  CardsLockedInBattle: ([player, cardId, locked]) => `${player} 的卡种 ${cardId} 有 ${locked} 张锁在对局里，不能转出`,
  // 对战合约、规则合约
  NotAdmin: () => '只有管理员才能做这个操作（当前钱包不是卡牌合约的管理员）',
  InvalidRules: ([address]) => `${address} 不是合约地址（没有代码）`,
  InvalidTimeoutLimit: () => '超时上限至少是 1',
  UnknownCard: ([id]) => `卡种编号 ${id} 不存在`,
  UnknownSkill: ([id]) => `技能编号 ${id} 不存在`,
  SameSkill: () => '组合的两个技能不能是同一个',
  TooManyEffects: () => '一个技能 / 组合最多 3 个效果',
  InvalidEffect: ([index]) => `第 ${Number(index) + 1} 个效果的数值或持续回合不对`,
  // 对战合约的对局流程（后台的「推进」按钮会碰到）
  NothingToSettle: () => '现在没有可以推进的：期限还没到，或者还在等人亮牌',
  WrongStatus: () => '这局已经不在进行中了，刷新看看',
  UnknownMatch: ([id]) => `对局 #${id} 不存在`,
};

/** 把发交易过程中的错误翻成中文：合约回滚（自定义错误）、钱包拒绝、网络不对、其它 */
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
      return `钱包不在 ${L1_CHAIN_NAME} 上，请先点「切换网络」`;
    }
  }

  return walletErrorMessage(err);
};

/**
 * 调合约的一个写函数（contract 是 { address, abi }，默认卡牌合约）：用读链 RPC 模拟（会回滚就直接报错，不弹钱包）
 * → 钱包签名发送 → 等确认。成功返回回执；失败抛出 Error，message 是中文提示。
 *
 * options.gas（10-27 加）：要等期限过了才能做的操作（对战合约的 settle 等）传这个。
 * 我们的链没有交易就不出块，按 latest 模拟和估算 gas 时看到的是最后一个块的旧时间，会误判「期限还没到」：
 * 10-27 实测真链上 eth_call 用 pending 能看到现在的时间，但 eth_estimateGas 不管写什么都按旧时间算。
 * 所以这类操作按 pending 模拟，并直接给定 gas 上限，不让钱包自己估算（只按实际用掉的 gas 收费）
 */
export const sendContractTx = async (walletClient, functionName, args = [], contract = cardsContract, options = {}) => {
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
    return receipt;
  } catch (err) {
    throw new Error(txErrorMessage(err));
  }
};

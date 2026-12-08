/**
 * 给各个面板用的「发一笔合约交易」hook（链改造阶段 D）：记录正在进行的操作（按钮显示「处理中」），
 * 成功后提示并重新读链，失败时弹出中文错误。
 */
import { useCallback, useState } from 'react';

import { sendContractTx } from './tx';

/** 返回 { pending, run }。pending 是正在进行的操作的 key（没有时是空字符串） */
export const useTxRunner = ({ walletClient, notify, refresh }) => {
  const [pending, setPending] = useState('');

  // 发一笔交易：key 标识是哪个按钮；contract 不传就是卡牌合约（对战改造起也可以传对战合约、规则合约）；
  // options 原样交给 sendContractTx（要等期限过了才能做的操作传 { gas }）。
  // 成功返回 true，失败返回 false（错误已经弹出提示）
  const run = useCallback(async (key, functionName, args, successMessage, contract, options) => {
    setPending(key);

    try {
      await sendContractTx(walletClient, functionName, args, contract, options);
      notify(successMessage);
      await refresh();
      return true;
    } catch (err) {
      notify(err.message, 'error');
      return false;
    } finally {
      setPending('');
    }
  }, [walletClient, notify, refresh]);

  return { pending, run };
};

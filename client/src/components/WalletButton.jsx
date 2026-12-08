/**
 * WalletButton —— 顶栏右边的钱包按钮（前端美化 2.3，11-03）：整页 3D 的注册页、选择小人页用。
 * 没连钱包显示「Connect Wallet」；连上了显示缩略地址，鼠标移上去变成「Disconnect」，点了断开。
 * 和 PageHOC 顶栏里的那段一样（PageHOC 没改）。
 * 11-05：连上的是管理员的钱包时，左边多一个「管理后台」按钮（AdminButton，普通玩家没有）。
 */
import React from 'react';

import AdminButton from './AdminButton';
import CustomButton from './CustomButton';
import { useGlobalContext } from '../context';
import { shortAddress } from '../chain/format';

/** 钱包按钮 */
const WalletButton = () => {
  const { walletAddress, connectWallet, disconnectWallet } = useGlobalContext();

  if (!walletAddress) return <CustomButton title="Connect Wallet" handleClick={connectWallet} />;

  return (
    // 手机上两个按钮一行放不下就换行，靠右（11-05）
    <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
      {/* 管理员的钱包多一个「管理后台」按钮（11-05），普通玩家这里什么都没有 */}
      <AdminButton />

      {/* 地址本身就是断开按钮：hover 时文案变成 Disconnect */}
      <button
        type="button"
        onClick={disconnectWallet}
        title="点击断开钱包连接"
        className="group font-rajdhani font-bold text-white text-sm px-4 py-2 rounded-lg bg-siteDimBlack hover:bg-siteViolet"
      >
        <span className="group-hover:hidden">{shortAddress(walletAddress)}</span>
        <span className="hidden group-hover:inline">Disconnect</span>
      </button>
    </div>
  );
};

export default WalletButton;

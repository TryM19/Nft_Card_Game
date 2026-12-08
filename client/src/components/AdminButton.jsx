/**
 * AdminButton —— 顶栏里的「管理后台」按钮（11-05 加）。
 * 只有连上的钱包是管理员时才显示。管理员 = 卡牌合约的 owner，和管理后台认的一样
 * （chain/data.js 的 loadCatalog 每出一个新块读一次，链上交接了管理员，按钮也跟着换人）。
 * 普通玩家、没连钱包、目录还没读到时什么都不显示。
 * 点了在新标签页打开管理后台（地址是 chain/config.js 的 ADMIN_URL），游戏这页不动。
 * 放在钱包按钮的左边：PageHOC 的顶栏（大厅、加入、卡池）和 WalletButton（注册页、选择小人页）。
 *
 * 它只是给管理员的入口：后台本身照样要用资源服务的令牌登录，链上的管理操作合约也只认管理员钱包。
 */
import React from 'react';

import { ADMIN_URL } from '../chain/config';
import { sameAddress } from '../chain/format';
import { useGlobalContext } from '../context';

/** 管理后台按钮：当前钱包是卡牌合约的管理员才显示，否则返回 null */
const AdminButton = () => {
  const { walletAddress, catalog } = useGlobalContext();

  // 不是管理员（也包括没连钱包、目录还没读到）就不显示
  if (!sameAddress(walletAddress, catalog?.owner)) return null;

  return (
    // 后台是另一个网站，用普通链接在新标签页打开；样式和旁边的地址按钮一样，文字不换行
    <a
      href={ADMIN_URL}
      target="_blank"
      rel="noopener noreferrer"
      title="在新标签页打开管理后台"
      className="whitespace-nowrap font-rajdhani font-bold text-white text-sm px-4 py-2 rounded-lg bg-siteDimBlack hover:bg-siteViolet"
    >
      管理后台
    </a>
  );
};

export default AdminButton;

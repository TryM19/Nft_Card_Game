/**
 * PageHOC —— 页面级高阶组件（Higher-Order Component）
 * 职责：为所有「非战斗」页面（首页 / 创建对战 / 加入对战）套上统一的外壳布局：
 *   左半屏：Logo（点击回首页）+ 连接钱包按钮 + 大标题 + 描述文字 + 业务内容 + 页脚
 *   右半屏：英雄背景大图（xl 以下屏幕会纵向堆叠）
 *
 * 用法（在页面文件底部导出时包一层）：
 *   export default PageHOC(Home, <>标题</>, <>描述</>);
 *
 * 11-06（用户：Edge 里往下滑背景图没有了）：左右两栏包进 styles.hocLayout（至少一屏高、跟着内容变高），外壳只管滚动；
 *   宽屏时右边的大图钉在窗口上（sticky），内容超出一屏、往下滚时一直看得见，左边的黑底也一直铺到最下面
 *
 * 参数：
 *   @param {React.ComponentType} Component 真正的页面内容组件
 *   @param {React.ReactNode} title         页面大标题（可传 JSX，便于换行）
 *   @param {React.ReactNode} description   标题下方的说明文字
 *   @returns {React.FC} 包装后的新组件（注意是「函数返回函数」的柯里化写法，
 *            外层拿到配置，内层才是真正被路由渲染的组件，这样才能合法使用 Hook）
 */
import React from 'react';
import { useNavigate } from 'react-router-dom';

import { getAssets } from '../assets/assetStore';
import styles from '../styles';
import AdminButton from './AdminButton';
import Alert from './Alert';
import CustomButton from './CustomButton';
import { useGlobalContext } from '../context';

/** 0x1234...abcd：地址太长，界面上只显示头尾 */
const shortenAddress = (address) => `${address.slice(0, 6)}...${address.slice(-4)}`;

const PageHOC = (Component, title, description) => () => {
  // 路由跳转句柄：供 Logo 点击返回首页
  const navigate = useNavigate();
  // 钱包状态：没连就显示「Connect Wallet」按钮，连上就显示缩略地址
  const { walletAddress, connectWallet, disconnectWallet, showAlert } = useGlobalContext();
  // Logo 和右侧大图可以来自资源服务（后台「界面素材」里替换）
  const { logo, heroImg } = getAssets().ui;

  return (
    <div className={styles.hocContainer}>
      {/* 全局提示条：注册成功 / 连接失败等消息都从这里冒出来 */}
      {showAlert?.status && <Alert type={showAlert.type} message={showAlert.message} />}

      {/* 左右两栏（11-06 包进这一层）：至少一屏高，内容多了跟着变高，两栏一起拉长，往下滚也不露白 */}
      <div className={styles.hocLayout}>
        {/* 左侧内容区：纵向排列 Logo / 正文 / 页脚 */}
        <div className={styles.hocContentBox}>
          <div className="flex flex-row items-center justify-between w-full">
            <img src={logo} alt="logo" className={styles.hocLogo} onClick={() => navigate('/')} />

            {/* 右边：管理员的钱包多一个「管理后台」按钮（11-05，普通玩家没有），再是钱包按钮；手机上一行放不下就换行，靠右 */}
            <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
              <AdminButton />

              {walletAddress ? (
                /* 地址本身就是断开按钮：hover 时文案变成 Disconnect */
                <button
                  type="button"
                  onClick={disconnectWallet}
                  title="点击断开钱包连接"
                  className="group font-rajdhani font-bold text-white text-sm px-4 py-2 rounded-lg bg-siteDimBlack hover:bg-siteViolet"
                >
                  <span className="group-hover:hidden">{shortenAddress(walletAddress)}</span>
                  <span className="hidden group-hover:inline">Disconnect</span>
                </button>
              ) : (
                <CustomButton title="Connect Wallet" handleClick={connectWallet} />
              )}
            </div>
          </div>

          <div className={styles.hocBodyWrapper}>
            <div className="flex flex-row w-full">
              {/* head-text 是 index.css 中的自定义渐变文字样式 */}
              <h1 className={`flex ${styles.headText} head-text`}>{title}</h1>
            </div>

            <p className={`${styles.normalText} my-10`}>{description}</p>

            {/* 各页面自己的业务内容在此插入 */}
            <Component />
          </div>

          <p className={styles.footerText}>Made wiht ❤ by jsm</p>
        </div>

        {/* 右侧英雄图：flex-1 占满剩余宽度，object-cover 保证不变形。
            11-06：宽屏时这一栏跟着左边一起变高，图片钉在窗口上（sticky，一屏高），往下滚时一直看得见 */}
        <div className="flex flex-1">
          <img src={heroImg} alt="hero-img" className="w-full xl:h-screen xl:sticky xl:top-0 object-cover"></img>
        </div>
      </div>
    </div>
  );
};

export default PageHOC;

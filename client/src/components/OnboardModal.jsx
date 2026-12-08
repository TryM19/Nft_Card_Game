/* eslint-disable react/jsx-no-bind */
/**
 * OnboardModal —— 入场引导弹窗
 * 职责：把「连上钱包」拆成用户能一步步照做的 4 个动作，缺哪一步就挡在页面上提示哪一步：
 *   step 0 安装钱包 -> 1 连接账户 -> 2 切到我们的链 -> 3 领 02（付手续费的币）-> -1 就绪（弹窗关闭）
 * 状态来自 utils/Onboard.js 的 GetParams()，账户/网络一变就重新检测。
 * 对战改造第 4 步（10-27）：网络从 Fuji 换成我们的链；领测试币从外面的水龙头网站换成游戏里直接领（chain/faucet.js）。
 */
import { useEffect, useState } from 'react';
import Modal from 'react-modal';
import { useLocation } from 'react-router-dom';

import styles from '../styles';
import CustomButton from './CustomButton';
import { useGlobalContext } from '../context';
import { L1_CHAIN_NAME } from '../chain/config';
import { claimFaucet } from '../chain/faucet';
import { format02 } from '../chain/format';
import { GetParams, SwitchNetwork, getInjectedProvider } from '../utils/Onboard';

/** 入场引导弹窗：按 step 显示当前缺的那一步，step 为 -1 时关闭 */
const OnboardModal = () => {
  const [modalIsOpen, setIsOpen] = useState(false);
  const { connectWallet, setStep: setGlobalStep, setShowAlert } = useGlobalContext();
  const [step, setStep] = useState(-1);
  const [params, setParams] = useState(null); // GetParams 的结果：第 3 步要用地址、余额、水龙头状态
  const [claiming, setClaiming] = useState(false);
  const [claimError, setClaimError] = useState('');
  // 前端美化第 1 步（10-28）：首页（"/"）只是介绍，不弹引导；点「开始游戏」进注册页或大厅时再弹。
  // 训练场第 6 步（11-06）：训练场（"/training" 开头的两页）不上链、不用钱包，也不弹
  const { pathname } = useLocation();
  const needsWallet = pathname !== '/' && !pathname.startsWith('/training');

  // 重新检测钱包环境，更新弹窗步骤，并把 step 同步给全局 context
  async function resetParams() {
    const currentStep = await GetParams();
    setParams(currentStep);
    setStep(currentStep.step);
    setGlobalStep(currentStep.step); // 同步给 context：页面按它判断能不能玩
    setIsOpen(currentStep.step !== -1);
  }

  // 点「领 02」：调资源服务的水龙头，到账后重新检测；失败把原因显示在弹窗里
  async function handleClaim() {
    setClaiming(true);
    setClaimError('');

    try {
      const result = await claimFaucet(params.account);
      setShowAlert({ status: true, type: 'success', message: `领到了 ${result.amount} 个 02` });
      await resetParams();
    } catch (error) {
      setClaimError(error.message);
    } finally {
      setClaiming(false);
    }
  }

  // 把地址复制到剪贴板（水龙头没开时，玩家要把地址发给管理员）
  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(params.account);
      setShowAlert({ status: true, type: 'info', message: '地址已复制' });
    } catch {
      setShowAlert({ status: true, type: 'failure', message: '复制失败，请手动选中地址复制' });
    }
  }

  // 首次加载先检测一次；切账户、切网络时重新检测
  useEffect(() => {
    resetParams();

    const eth = getInjectedProvider();
    if (!eth) return undefined;

    // 切账户、切网络后重新体检，弹窗自动跟着更新/关闭
    eth.on('chainChanged', resetParams);
    eth.on('accountsChanged', resetParams);

    return () => {
      eth.removeListener?.('chainChanged', resetParams);
      eth.removeListener?.('accountsChanged', resetParams);
    };
  }, []);

  // 第 3 步（02 不够）：水龙头开着就直接领，没开就让玩家把地址发给管理员
  const renderClaimStep = () => (
    <>
      <p className={styles.modalText}>
        账户里的 02 不够付手续费
      </p>
      <p className="font-rajdhani text-white text-lg mb-4 text-center">
        现在有 {format02(params.balance)} 个，低于 {params.minBalance} 个就要领。02 是我们链上付手续费的币，注册、出牌都要用
      </p>
      {params.faucet.enabled ? (
        <CustomButton
          title={claiming ? '领取中…' : `领 ${params.faucet.amount} 个 02`}
          handleClick={claiming ? undefined : handleClaim}
        />
      ) : (
        <>
          <p className="font-rajdhani text-white text-lg mb-2 text-center">
            游戏的水龙头没有开，请把你的地址发给管理员领 02：
          </p>
          <p className="font-mono text-siteWhite text-sm mb-3 break-all text-center">{params.account}</p>
          <CustomButton title="复制地址" handleClick={copyAddress} />
        </>
      )}
      {claimError && <p className="font-rajdhani text-red-400 text-lg mt-3 text-center">{claimError}</p>}
      <CustomButton title="重新检测" handleClick={resetParams} restStyles="mt-4" />
    </>
  );

  // 按步骤生成弹窗内容：提示文字 + 对应的操作按钮
  const generateStep = (st) => {
    switch (st) {
      case 0:
        return (
          <>
            <p className={styles.modalText}>
              没有检测到浏览器钱包，请先安装 MetaMask（安装后刷新本页）
            </p>
            <CustomButton
              title="安装 MetaMask"
              handleClick={() => window.open('https://metamask.io/download/', '_blank')}
            />
            <p className="font-rajdhani text-white text-sm mt-4 text-center opacity-70">
              已经装了插件？可能是插件注入较慢或被禁用，点下面重新检测
            </p>
            <CustomButton title="重新检测" handleClick={resetParams} restStyles="mt-2" />
          </>
        );

      case 1:
        return (
          <>
            <p className={styles.modalText}>
              还没有把钱包账户授权给本站
            </p>
            <CustomButton
              title="连接钱包"
              handleClick={async () => {
                await connectWallet();
                await resetParams();
              }}
            />
          </>
        );

      case 2:
        return (
          <>
            <p className={styles.modalText}>
              当前网络不对，请切换到 {L1_CHAIN_NAME}
            </p>
            <p className="font-rajdhani text-white text-lg mb-4 text-center opacity-80">
              钱包里还没有这条链的话，会先弹出「添加网络」
            </p>
            <CustomButton
              title="切换网络"
              handleClick={async () => {
                await SwitchNetwork();
                await resetParams();
              }}
            />
          </>
        );

      case 3:
        return renderClaimStep();

      default:
        return <p className={styles.modalText}>Good to go!</p>;
    }
  };

  return (
    <Modal
      isOpen={modalIsOpen && needsWallet}
      ariaHideApp={false}
      className={`relative ${styles.flexCenter} flex-col w-[90%] max-w-xl px-8 py-10 rounded-2xl outline-none ${styles.glassEffect}`}
      overlayClassName="Overlay"
    >
      <button
        type="button"
        onClick={() => setIsOpen(false)}
        className="absolute top-3 right-4 text-white text-2xl font-bold opacity-60 hover:opacity-100"
        aria-label="close"
      >
        ×
      </button>

      {generateStep(step)}
    </Modal>
  );
};

export default OnboardModal;

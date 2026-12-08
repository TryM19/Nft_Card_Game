/**
 * Register —— 玩家注册页（路由 "/register"）
 * 职责：让用户输入游戏昵称，在卡牌合约 v2 上注册成玩家（registerPlayer）；都办好的直接去大厅（/create-battle）。
 * 前端美化第 1 步（10-28）：原来这是首页（Home，路由 "/"），首页换成了 Landing，这里改名成注册页、路由改成 "/register"。
 *
 * 对战改造第 4 步（10-27）：从 Fuji 旧合约换到我们自己的链。
 *   - 昵称 1 ~ 96 字节，可以用中文、符号、表情，可以和别人重名，注册后不能改。
 *   - 注册不再送卡（旧合约注册时会铸造一张随机战斗卡）：卡牌由管理员在后台铸造（用户 10-27 定）。
 *   - 注册交易要付 02 手续费，没有 02 的话入场引导会先让你领。
 *
 * 前端美化 2.3（11-03）：整页 3D 展示台（和选择小人页共用 components/avatar/AvatarShowcase.jsx），分三步
 * （用户看了第一版截图后定的：「先连接钱包再注册，然后在注册页面选择小人，完成后保存小人」）：
 *   ① 连接钱包 → ② 起昵称、发注册交易 → ③ 注册好了才能在展示台上选小人，点「保存小人」让钱包签名（不花手续费）→ 进大厅。
 *   ①② 时小人站在台子上给你看，但不能选。这次刚注册的一定停在第 ③ 步（先选中以前存过的那款）；
 *   本来就注册好、也存过小人的打开本页直接去大厅；注册了还没存小人的停在第 ③ 步。
 */
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { CustomInput, CustomButton } from '../components';
import AvatarShowcase, { useAvatarShowcase } from '../components/avatar/AvatarShowcase';
import WalletButton from '../components/WalletButton';
import styles from '../styles';
import { useGlobalContext } from '../context';
import { loadAvatarChoice, saveAvatarChoice } from '../avatars/api';
import { fallbackAvatarFor } from '../avatars/catalog';
import { cardsContract } from '../chain/config';
import { sendContractTx } from '../chain/tx';
import { walletErrorMessage } from '../chain/wallet';

// 注册的三步
const STEPS = ['连接钱包', '注册昵称', '选择小人'];

// 步骤条的样式：做完的、当前这一步、还没到的（圆圈和字）
const DOT_STYLE = {
  done: 'border-violet-400 bg-violet-500/30 text-violet-100',
  now: 'border-violet-300 bg-violet-600 text-white',
  todo: 'border-white/25 text-white/50',
};

const LABEL_STYLE = {
  done: 'text-violet-100',
  now: 'font-bold text-white',
  todo: 'text-white/50',
};

/** 步骤条（放在面板最上面一行）：current 是第几步（1 ~ 3）；做完的打勾，当前这一步亮。手机上不画步骤之间的连线 */
const StepBar = ({ current }) => (
  <ol className="mb-3 flex items-center justify-center gap-2 sm:gap-3 border-b border-white/10 pb-2 font-rajdhani text-sm sm:text-base">
    {STEPS.map((label, i) => {
      const n = i + 1;
      const state = n < current ? 'done' : n === current ? 'now' : 'todo';

      return (
        <li key={label} className="flex items-center gap-1.5 sm:gap-3">
          <span className={`flex h-6 w-6 sm:h-7 sm:w-7 items-center justify-center rounded-full border font-bold ${DOT_STYLE[state]}`}>
            {state === 'done' ? '✓' : n}
          </span>
          <span className={`whitespace-nowrap ${LABEL_STYLE[state]}`}>{label}</span>
          {n < STEPS.length && <span className="hidden sm:block h-px w-8 bg-white/25" />}
        </li>
      );
    })}
  </ol>
);

/** 注册页：① 连接钱包 → ② 起昵称注册 → ③ 选小人保存；都办好的玩家自动跳到大厅 */
const Register = () => {
  const { walletClient, walletAddress, connectWallet, player, catalogError, setShowAlert } = useGlobalContext();
  const showcase = useAvatarShowcase();
  // 受控输入框的值：玩家昵称（CustomInput 按 UTF-8 字节数限制长度）
  const [playerName, setPlayerName] = useState('');
  const [busy, setBusy] = useState(''); // 正在做的：'register'（注册交易）/ 'avatar'（签名保存小人），防止连点
  const [savedAvatar, setSavedAvatar] = useState(undefined); // 资源服务里存的小人：undefined 还没读到，null 没存过
  const justRegistered = useRef(false); // 这次在本页注册的：注册完一定停在第 ③ 步（哪怕以前在 /avatar 存过小人）
  const navigate = useNavigate();

  const registered = !!player?.registered;
  // 现在在第几步：没连钱包 ①；连了还没注册 ②；注册了 ③
  const current = !walletAddress ? 1 : registered ? 3 : 2;
  // 连了钱包、还没读到玩家信息；注册了、还没读到存的小人
  const loadingPlayer = !!walletAddress && !player;
  const checkingAvatar = registered && savedAvatar === undefined;

  // 注册好了以后读存的小人，第 ③ 步先选中它（没存过就选对战里按地址配的那款）
  useEffect(() => {
    setSavedAvatar(undefined);
    if (!walletAddress || !registered) return undefined;
    // 换了地址或者离开页面以后才回来的结果不要
    let stale = false;

    loadAvatarChoice(walletAddress).then((avatar) => {
      if (stale) return;
      setSavedAvatar(avatar);
      showcase.adopt(avatar ?? fallbackAvatarFor(walletAddress));
    });

    return () => { stale = true; };
  }, [walletAddress, registered]);

  // 本来就注册好、也存过小人的（不是这次刚注册的）直接去大厅
  useEffect(() => {
    if (savedAvatar && !justRegistered.current) navigate('/create-battle');
  }, [savedAvatar]);

  /**
   * 第 ② 步点 Register：检查填了昵称 → 发 registerPlayer 交易（先模拟，合约会拒绝的不弹钱包）→ 等确认。
   * 确认后出新块，context 重新读到「已注册」，页面自己进到第 ③ 步
   */
  const handleRegister = async () => {
    // 钱包没连上时 walletClient 是 null，先提示连接
    if (!walletClient) {
      setShowAlert({ status: true, type: 'info', message: '请先点右上角的 Connect Wallet 连接钱包' });
      return;
    }

    const name = playerName.trim();

    if (!name) {
      setShowAlert({ status: true, type: 'info', message: '先输入一个昵称' });
      return;
    }

    // 发交易前就记下：交易确认时 context 可能先读到「已注册」，这时也要停在第 ③ 步
    justRegistered.current = true;
    setBusy('register');

    try {
      await sendContractTx(walletClient, cardsContract, 'registerPlayer', [name]);
      setShowAlert({ status: true, type: 'success', message: `${name}，恭喜你成为链上玩家！最后一步：挑一款小人` });
    } catch (error) {
      justRegistered.current = false;
      setShowAlert({ status: true, type: 'failure', message: error.message });
    } finally {
      setBusy('');
    }
  };

  /** 第 ③ 步点「保存小人」：钱包签名后存进资源服务，然后去大厅 */
  const handleSaveAvatar = async () => {
    // 点下去那一刻选的小人（签名期间再换也不影响这次）
    const { avatar } = showcase;
    setBusy('avatar');

    try {
      await saveAvatarChoice({
        address: walletAddress,
        avatar: avatar.id,
        signMessage: (message) => walletClient.signMessage({ message }),
      });

      setShowAlert({ status: true, type: 'success', message: `你的小人是「${avatar.name}」，去大厅开战吧！` });
      navigate('/create-battle');
    } catch (error) {
      setShowAlert({ status: true, type: 'failure', message: walletErrorMessage(error) });
      setBusy('');
    }
  };

  // 第 ① 步：连接钱包
  const connectPanel = (
    <>
      <p className="font-rajdhani text-xl font-bold text-white">第一步：连接钱包</p>
      <p className="mt-1 font-rajdhani text-sm text-violet-100/70">用钱包登录，不用账号密码。连上以后起昵称注册，最后挑一款小人。</p>
      <CustomButton title="Connect Wallet" handleClick={connectWallet} restStyles="mt-4" />
    </>
  );

  // 第 ② 步：起昵称、注册（昵称和按钮排在一行，窄屏放不下时自动换行）
  const registerPanel = (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 [&>label]:mb-0">
        {/* 昵称输入框：value / handleValueChange 构成受控组件 */}
        <CustomInput
          label="Name"
          placeHolder="输入昵称（可以用中文）"
          value={playerName}
          handleValueChange={setPlayerName}
        />

        {/* 注册按钮：还没读到玩家信息、交易进行中不响应点击 */}
        <CustomButton
          title={loadingPlayer ? '读取中…' : busy === 'register' ? '注册中…' : 'Register'}
          handleClick={busy || loadingPlayer ? undefined : handleRegister}
        />
      </div>
      <p className="mt-3 font-rajdhani text-sm text-violet-100/70">注册要付一点 02 手续费，昵称注册后不能改。注册好了再挑小人。</p>
    </>
  );

  // 第 ③ 步：选小人、保存（也可以先跳过，对战里按地址配一款）
  const avatarPanel = (
    <>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <CustomButton
          title={checkingAvatar ? '读取中…' : busy === 'avatar' ? '签名保存中…' : '保存小人'}
          handleClick={busy || checkingAvatar ? undefined : handleSaveAvatar}
        />
        <p className={styles.infoText} onClick={() => navigate('/create-battle')}>先跳过，进大厅</p>
      </div>
      <p className="mt-3 font-rajdhani text-sm text-violet-100/70">保存只要在钱包里签个名、不花钱；以后在大厅的「我的小人」里还能换。</p>
    </>
  );

  return (
    <AvatarShowcase
      showcase={showcase}
      title="注册成为链上玩家"
      picking={current === 3 && !checkingAvatar}
      headerRight={<WalletButton />}
    >
      {/* 读不到卡牌合约（没配置地址、链连不上）时，说明原因 */}
      {catalogError && <p className="font-rajdhani text-red-400 text-lg">{catalogError}</p>}

      <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-black/40 px-5 py-4 backdrop-blur">
        <StepBar current={current} />
        {{ 1: connectPanel, 2: registerPanel, 3: avatarPanel }[current]}
      </div>
    </AvatarShowcase>
  );
};

export default Register;

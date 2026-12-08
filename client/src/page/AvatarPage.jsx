/**
 * AvatarPage —— 选择小人页（路由 "/avatar"，前端美化第 2 步，10-29）
 * 上面是 3D 展示台（components/avatar/AvatarStage.jsx），四款小人站在发光的台子上；
 * 下面是选中小人的名字、介绍，和预览动作的按钮（待机、走路、攻击、受击、胜利、失败）。
 * 选小人的方式：点台子上的小人，或者点左右箭头、按键盘左右键。
 * 前端美化 2.3（11-03）：能保存了。连了钱包时先选中对战里现在用的那款；点「保存」让钱包签名（不花手续费），
 *   资源服务验证后按地址存（avatars/api.js），对手在对战页看到的就是它。大厅的「我的小人」进这里。
 *   页面的架子（展示台、顶栏、左右切换）挪到了 components/avatar/AvatarShowcase.jsx，和注册页共用。
 */
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { CustomButton } from '../components';
import AvatarShowcase, { useAvatarShowcase } from '../components/avatar/AvatarShowcase';
import WalletButton from '../components/WalletButton';
import { loadAvatarChoice, saveAvatarChoice } from '../avatars/api';
import { AVATAR_ACTIONS, avatarById, fallbackAvatarFor } from '../avatars/catalog';
import { walletErrorMessage } from '../chain/wallet';
import { useGlobalContext } from '../context';

/** 选择小人页 */
const AvatarPage = () => {
  const navigate = useNavigate();
  const { walletAddress, walletClient, setShowAlert } = useGlobalContext();
  const showcase = useAvatarShowcase();
  const { selected, avatar, action, play, adopt } = showcase;
  const [saved, setSaved] = useState(null); // 资源服务里存的那款（null：没存过、没连钱包、还没读到）
  const [saving, setSaving] = useState(false); // 正在签名保存，防止连点

  // 连上钱包（或换了地址）后读存的选择；玩家还没自己换过的话，选中对战里现在用的那款
  useEffect(() => {
    setSaved(null);
    if (!walletAddress) return undefined;
    // 换了地址或者离开页面以后才回来的结果不要
    let stale = false;

    loadAvatarChoice(walletAddress).then((avatarId) => {
      if (stale) return;
      setSaved(avatarId);
      adopt(avatarId ?? fallbackAvatarFor(walletAddress));
    });

    return () => { stale = true; };
  }, [walletAddress]);

  /** 点「保存」：钱包签名后存进资源服务 */
  const save = async () => {
    if (!walletClient) {
      setShowAlert({ status: true, type: 'info', message: '请先点右上角的 Connect Wallet 连接钱包' });
      return;
    }

    setSaving(true);

    try {
      await saveAvatarChoice({
        address: walletAddress,
        avatar: selected,
        signMessage: (message) => walletClient.signMessage({ message }),
      });

      setSaved(selected);
      setShowAlert({ status: true, type: 'success', message: `保存好了，对手在对战里会看到你的「${avatar.name}」` });
    } catch (error) {
      setShowAlert({ status: true, type: 'failure', message: walletErrorMessage(error) });
    } finally {
      setSaving(false);
    }
  };

  /** 保存按钮下面那行：对战里现在用的是哪款 */
  const statusText = () => {
    if (!walletAddress) return '连上钱包后可以保存，对手在对战里会看到你选的小人';
    if (saved === selected) return `✓ 对战里用的就是「${avatar.name}」`;
    const current = avatarById(saved ?? fallbackAvatarFor(walletAddress)).name;
    return saved ? `对战里现在用的是「${current}」，点「保存」换成「${avatar.name}」` : `还没保存过，对战里按地址给你配的是「${current}」`;
  };

  const unchanged = !!walletAddress && saved === selected;

  return (
    <AvatarShowcase
      showcase={showcase}
      title="选择你的小人"
      headerRight={(
        <>
          <p className="hidden sm:block font-rajdhani tracking-[0.35em] text-sm text-violet-200/80">
            CHOOSE YOUR LEGEND
          </p>
          <WalletButton />
        </>
      )}
    >
      {/* 动作预览 */}
      <div
        className="flex flex-wrap justify-center gap-2 rounded-2xl border border-white/10 bg-black/30 p-2 backdrop-blur"
      >
        {AVATAR_ACTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => play(item.id)}
            className={`rounded-xl px-4 py-2 font-rajdhani text-base font-semibold transition-colors ${action === item.id ? 'bg-violet-600 text-white' : 'text-violet-100 hover:bg-white/10'}`}
          >
            {item.name}
          </button>
        ))}
      </div>

      {/* 保存、回大厅；下面一行说对战里现在用的是哪款 */}
      <div className="flex flex-col items-center gap-2">
        <div className="flex gap-3">
          <CustomButton
            title={saving ? '签名保存中…' : '保存'}
            handleClick={saving || unchanged ? undefined : save}
            restStyles={unchanged ? 'opacity-50 cursor-default' : ''}
          />
          <CustomButton
            title="回大厅"
            handleClick={() => navigate('/create-battle')}
            restStyles="bg-white/10 hover:bg-white/20"
          />
        </div>
        <p className="font-rajdhani text-base text-violet-100/80">{statusText()}</p>
      </div>
    </AvatarShowcase>
  );
};

export default AvatarPage;

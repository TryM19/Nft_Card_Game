/**
 * Training —— 训练场（路由 "/training"，训练场第 6 步，11-06；设计见 docs/训练场-进度.md）
 * 和 NPC「训练师」打一局练习：不上链、不用钱包、不花 02、不锁卡；规则数值和真对局一样（训练服务开局时从真链读）。
 *   1. 选我的 8 张：能上场的卡种都能选，每种最多 8 张，不用持有（用户 11-06 定）
 *   2. 选对手的卡组：训练服务给的预设（均衡、五个属性、和我一样、随机）
 *   3. 「开始训练」：训练服务开一局，进对战页 /training/:id（和真对局同一个 3D 对战页）
 * 连了钱包、注册过就带上昵称和小人（对战页显示），没连显示「你」。
 *
 * 页面本体只负责内容，外层的 Logo、标题、背景图由 PageHOC 统一提供。
 */
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { CustomButton, DeckPicker, PageHOC } from '../components';
import { deckToIds, deckTotal, useDeck } from '../components/DeckPicker';
import styles from '../styles';
import { useGlobalContext } from '../context';
import { useAvatarChoice } from '../avatars/api';
import { DECK_SIZE } from '../chain/matches';
import { fetchPresets, startTraining } from '../training/api';

/** 训练场：选卡组、选对手、开始训练 */
const Training = () => {
  const { player, catalog, catalogError, setShowAlert } = useGlobalContext();
  const [deck, setDeck] = useDeck(catalog, player, true);
  const [presets, setPresets] = useState(null); // 对手卡组的预设，读到之前是 null
  const [presetError, setPresetError] = useState(''); // 读不到预设的原因（训练服务没开等）
  const [npcPreset, setNpcPreset] = useState('balanced');
  const [busy, setBusy] = useState(false);
  const registered = Boolean(player?.registered);
  const myAvatar = useAvatarChoice(registered ? player.account : null); // 连了钱包时，对战里用的那款小人
  const navigate = useNavigate();

  // 读对手卡组的预设
  useEffect(() => {
    let alive = true;

    fetchPresets().then(
      (list) => alive && setPresets(list),
      (err) => alive && setPresetError(err.message),
    );

    return () => { alive = false; };
  }, []);

  /** 「开始训练」：检查卡组 → 训练服务开一局 → 进对战页 */
  const handleStart = async () => {
    if (deckTotal(deck) !== DECK_SIZE) {
      setShowAlert({ status: true, type: 'info', message: `要选满 ${DECK_SIZE} 张卡` });
      return;
    }

    setBusy(true);

    try {
      const id = await startTraining({
        deck: deckToIds(deck).map(Number),
        npcPreset,
        nickname: registered ? player.nickname : undefined,
        avatar: registered ? myAvatar : undefined,
        address: registered ? player.account : undefined,
      });

      navigate(`/training/${id}`);
    } catch (err) {
      setShowAlert({ status: true, type: 'failure', message: err.message });
      setBusy(false);
    }
  };

  const chosen = presets?.find((preset) => preset.id === npcPreset);

  return (
    <>
      {catalogError && <p className="font-rajdhani text-red-400 text-lg mb-4">{catalogError}</p>}
      <p className="font-rajdhani text-siteWhite text-lg mb-4">
        {registered
          ? `玩家：${player.nickname}。训练不上链，不影响你的卡和 02。`
          : '不用连钱包也能练；连了钱包会显示你的昵称和小人。'}
      </p>

      <DeckPicker catalog={catalog} player={player} deck={deck} setDeck={setDeck} unlimited />

      <p className="font-rajdhani font-semibold text-2xl text-white mb-3">对手的卡组</p>
      {presetError && <p className="font-rajdhani text-red-400 text-lg mb-4">{presetError}</p>}
      {!presets && !presetError && <p className="font-rajdhani text-siteWhite text-lg mb-4">读取对手的卡组…</p>}
      {presets && (
        <div className="flex flex-wrap gap-2 mb-3">
          {presets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              title={preset.description}
              onClick={() => setNpcPreset(preset.id)}
              className={`rounded-md px-4 py-2 font-rajdhani text-lg font-bold ${npcPreset === preset.id ? 'bg-siteViolet text-white' : 'bg-siteDimBlack text-siteWhite hover:text-white'}`}
            >
              {preset.name}
            </button>
          ))}
        </div>
      )}
      {chosen && <p className="font-rajdhani text-siteWhite text-lg mb-6">训练师带：{chosen.description}</p>}

      <CustomButton
        title={busy ? '开局中…' : '开始训练'}
        handleClick={busy || !presets ? undefined : handleStart}
      />

      <p className={`${styles.infoText} mt-6`} onClick={() => navigate('/create-battle')}>回大厅（和真人对战）</p>
    </>
  );
};

// 用 PageHOC 包装：第 2、3 个参数分别是页面大标题与描述文字
export default PageHOC(
  Training,
  <>训练场</>,
  <>和 NPC「训练师」打一局练习：不上链、不用钱包，规则和数值都和真对局一样</>,
);

/**
 * CreateBattle —— 大厅 / 开房页（路由 "/create-battle"）
 * 职责：
 *   1. 选好 8 张卡（DeckPicker）、给房间起个名字，调对战合约 createMatch 开房（这 8 张卡从这时起锁住）
 *   2. 开了房就显示等待画面（GameLoad），没人加入前可以取消（cancelMatch，卡牌解锁）
 *   3. 有人加入、对局开始了就进对战页 /battle/:matchId
 *   4. 也可以去加入别人的房间（/join-battle）
 * 对战改造第 4 步（10-27）：从 Fuji 旧合约的 createBattle(名字) 换成新对战合约（房间按编号区分，名字可以重复）。
 * 前端美化 2.3（11-03）：最下面加「我的小人」入口：显示对战里现在用的那款，点了去 /avatar 换。
 * 三项调整第 5 步（11-03）：最下面再加「卡池」入口（配置了卡池地址时），点了去 /card-pool 领卡。
 * 训练场第 6 步（11-06）：最下面再加「训练场」入口，点了去 /training 和 NPC 练习。
 *
 * 页面本体只负责内容，外层的 Logo、标题、背景图由 PageHOC 统一提供。
 */
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { CustomButton, CustomInput, PageHOC, GameLoad, DeckPicker } from '../components';
import { deckToIds, deckTotal, useDeck } from '../components/DeckPicker';
import styles from '../styles';
import { useGlobalContext } from '../context';
import { useAvatarChoice } from '../avatars/api';
import { avatarById } from '../avatars/catalog';
import { battleContractAt, poolContract } from '../chain/config';
import { loadMatch } from '../chain/data';
import { DECK_SIZE, MATCH_STATUS } from '../chain/matches';
import { sendContractTx } from '../chain/tx';

/** 开房页：选卡组、输入房间名并开房；开了房显示等待画面 */
const CreateBattle = () => {
  const { walletClient, player, catalog, catalogError, blockNumber, setShowAlert } = useGlobalContext();
  const [battleName, setBattleName] = useState('');
  const [deck, setDeck] = useDeck(catalog, player);
  const [waitingMatch, setWaitingMatch] = useState(null); // 自己开的、还在等人的房间
  const [busy, setBusy] = useState(''); // 正在发的交易：'create' / 'cancel'
  const myAvatar = useAvatarChoice(player?.account ?? null); // 对战里现在用的小人（存过的，没存过按地址算）
  const navigate = useNavigate();

  // 没注册就回首页注册
  useEffect(() => {
    if (player && !player.registered) navigate('/register');
  }, [player]);

  // 我所在的对局：还在等人就显示等待画面；已经开始了（有人加入）就进对战页。每个新块都重新看一次
  useEffect(() => {
    if (!player?.activeMatchId || !catalog?.battle) {
      setWaitingMatch(null);
      return undefined;
    }

    let alive = true;

    loadMatch(catalog.battle, player.activeMatchId).then((match) => {
      if (!alive) return;

      if (match.status === MATCH_STATUS.ACTIVE) navigate(`/battle/${match.id}`);
      else setWaitingMatch(match.status === MATCH_STATUS.WAITING ? match : null);
    }).catch((error) => console.error('读对局失败：', error));

    return () => { alive = false; };
  }, [player?.activeMatchId, catalog?.battle, blockNumber]);

  // 把地址复制到剪贴板（卡不够时要把地址发给管理员）
  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(player.account);
      setShowAlert({ status: true, type: 'info', message: '地址已复制' });
    } catch {
      setShowAlert({ status: true, type: 'failure', message: '复制失败，请手动选中地址复制' });
    }
  };

  // 点 Create Battle：检查房间名和卡组 → 调 createMatch（先模拟，合约会拒绝的不弹钱包）→ 等确认，之后显示等待画面
  const handleCreate = async () => {
    const name = battleName.trim();

    if (!walletClient) {
      setShowAlert({ status: true, type: 'info', message: '请先连接钱包' });
      return;
    }

    if (!catalog?.battle) {
      setShowAlert({ status: true, type: 'failure', message: '卡牌合约还没登记对战合约，请联系管理员' });
      return;
    }

    if (!name) {
      setShowAlert({ status: true, type: 'info', message: '先给房间起个名字' });
      return;
    }

    if (deckTotal(deck) !== DECK_SIZE) {
      setShowAlert({ status: true, type: 'info', message: `要选满 ${DECK_SIZE} 张卡` });
      return;
    }

    setBusy('create');

    try {
      await sendContractTx(walletClient, battleContractAt(catalog.battle), 'createMatch', [name, deckToIds(deck)]);
      setShowAlert({ status: true, type: 'success', message: `房间「${name}」开好了，等人加入` });
    } catch (error) {
      setShowAlert({ status: true, type: 'failure', message: error.message });
    } finally {
      setBusy('');
    }
  };

  // 点「取消房间」：调 cancelMatch，卡牌解锁，回到开房表单
  const handleCancel = async () => {
    setBusy('cancel');

    try {
      await sendContractTx(walletClient, battleContractAt(catalog.battle), 'cancelMatch', [BigInt(waitingMatch.id)]);
      setShowAlert({ status: true, type: 'info', message: '房间已取消，卡牌已解锁' });
    } catch (error) {
      setShowAlert({ status: true, type: 'failure', message: error.message });
    } finally {
      setBusy('');
    }
  };

  return (
    <>
      {waitingMatch && (
        <GameLoad
          match={waitingMatch}
          nickname={player?.nickname}
          onCancel={handleCancel}
          cancelling={busy === 'cancel'}
        />
      )}

      {catalogError && <p className="font-rajdhani text-red-400 text-lg mb-4">{catalogError}</p>}

      <DeckPicker catalog={catalog} player={player} deck={deck} setDeck={setDeck} onCopyAddress={copyAddress} />

      <div className={'flex flex-col mb-5'}>
        <CustomInput
          label="Battle"
          placeHolder="房间名（可以用中文）"
          value={battleName}
          handleValueChange={setBattleName}
        />

        <CustomButton
          title={busy === 'create' ? '开房中…' : 'Create Battle'}
          handleClick={busy ? undefined : handleCreate}
          restStyles="mt-6"
        />
      </div>

      <p className={styles.infoText} onClick={() => navigate('/join-battle')}>Or join already existing battles</p>
      <p className={`${styles.infoText} mt-2`} onClick={() => navigate('/avatar')}>
        我的小人：{avatarById(myAvatar).name}（点这里换）
      </p>
      {poolContract && <p className={`${styles.infoText} mt-2`} onClick={() => navigate('/card-pool')}>卡池：免费领卡（点这里）</p>}
      <p className={`${styles.infoText} mt-2`} onClick={() => navigate('/training')}>训练场：和 NPC 练习，不上链（点这里）</p>
    </>
  );
};

// 用 PageHOC 包装：第 2、3 个参数分别是页面大标题与描述文字
export default PageHOC(
  CreateBattle,
  <>create<br /> a new Battle</>,
  <>Create your own battle and
    wait for other players to join you
  </>,
);

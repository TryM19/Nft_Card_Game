/**
 * JoinBattle —— 加入对战页（路由 "/join-battle"）
 * 职责：选好 8 张卡，从别人开的、还在等人的房间里挑一个加入（对战合约 joinMatch），对局随即开始，进对战页。
 * 对战改造第 4 步（10-27）：从 Fuji 旧合约的 joinBattle(名字) 换成新对战合约（按房间编号加入，加入时交上 8 张卡）。
 * 合约开房会出新块，所以不用再定时刷新：每个新块重新读一次大厅。
 */
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { CustomButton, PageHOC, DeckPicker } from '../components';
import { deckToIds, deckTotal, useDeck } from '../components/DeckPicker';
import styles from '../styles';
import { useGlobalContext } from '../context';
import { battleContractAt } from '../chain/config';
import { loadMatch, loadWaitingMatches } from '../chain/data';
import { sameAddress } from '../chain/format';
import { DECK_SIZE, MATCH_STATUS } from '../chain/matches';
import { sendContractTx } from '../chain/tx';

/** 加入对战页：选卡组 + 等人加入的房间列表，点 Join 加入 */
const JoinBattle = () => {
  const { walletClient, player, catalog, catalogError, blockNumber, setShowAlert } = useGlobalContext();
  const [deck, setDeck] = useDeck(catalog, player);
  const [matches, setMatches] = useState([]); // 等人加入的房间（不含自己开的）
  const [joining, setJoining] = useState(0); // 正在加入的房间编号，0 = 没有
  const navigate = useNavigate();

  // 没注册就回首页注册
  useEffect(() => {
    if (player && !player.registered) navigate('/register');
  }, [player]);

  // 已经在对局里了：进行中就进对战页，自己开的房还在等人就回开房页（那里显示等待画面）
  useEffect(() => {
    if (!player?.activeMatchId || !catalog?.battle) return undefined;
    let alive = true;

    loadMatch(catalog.battle, player.activeMatchId).then((match) => {
      if (!alive) return;

      if (match.status === MATCH_STATUS.ACTIVE) navigate(`/battle/${match.id}`);
      else if (match.status === MATCH_STATUS.WAITING) navigate('/create-battle');
    }).catch((error) => console.error('读对局失败：', error));

    return () => { alive = false; };
  }, [player?.activeMatchId, catalog?.battle, blockNumber]);

  // 每个新块重新读大厅（最新 50 局里等人加入的），去掉自己开的
  useEffect(() => {
    if (!catalog?.battle) return undefined;
    let alive = true;

    loadWaitingMatches(catalog.battle).then(
      (list) => alive && setMatches(list.filter((match) => !sameAddress(match.players[0], player?.account))),
      (error) => console.error('读大厅失败：', error),
    );

    return () => { alive = false; };
  }, [catalog?.battle, blockNumber, player?.account]);

  // 把地址复制到剪贴板（卡不够时要把地址发给管理员）
  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(player.account);
      setShowAlert({ status: true, type: 'info', message: '地址已复制' });
    } catch {
      setShowAlert({ status: true, type: 'failure', message: '复制失败，请手动选中地址复制' });
    }
  };

  // 点 Join：检查卡组 → 调 joinMatch（先模拟，合约会拒绝的不弹钱包）→ 等确认；对局开始后上面的 effect 会跳到对战页
  const handleJoin = async (match) => {
    if (!walletClient) {
      setShowAlert({ status: true, type: 'failure', message: '请先连接钱包' });
      return;
    }

    if (deckTotal(deck) !== DECK_SIZE) {
      setShowAlert({ status: true, type: 'info', message: `先在上面选满 ${DECK_SIZE} 张卡` });
      return;
    }

    setJoining(match.id);

    try {
      await sendContractTx(
        walletClient,
        battleContractAt(catalog.battle),
        'joinMatch',
        [BigInt(match.id), deckToIds(deck)],
      );

      setShowAlert({ status: true, type: 'success', message: `加入了「${match.name}」，对局开始！` });
    } catch (error) {
      setShowAlert({ status: true, type: 'failure', message: error.message });
    } finally {
      setJoining(0);
    }
  };

  return (
    <>
      {catalogError && <p className="font-rajdhani text-red-400 text-lg mb-4">{catalogError}</p>}

      <DeckPicker catalog={catalog} player={player} deck={deck} setDeck={setDeck} onCopyAddress={copyAddress} />

      <h2 className={styles.joinHeadText}>Available Battles:</h2>

      <div className={styles.joinContainer}>
        {matches.length ? matches.map((match) => (
          <div key={match.id} className={styles.flexBetween}>
            <p className={styles.joinBattleTitle}>
              #{match.id} {match.name}<span className="text-siteWhite text-base">　开房：{match.creatorNickname}</span>
            </p>
            <CustomButton
              title={joining === match.id ? 'Joining…' : 'Join'}
              handleClick={joining ? undefined : () => handleJoin(match)}
            />
          </div>
        ))
          : <p className={styles.joinLoading}>现在没有等人加入的房间，有人开房会自动出现在这里</p>}
      </div>
      <p className={styles.infoText} onClick={() => navigate('/create-battle')}>Or create a new battle</p>
    </>
  );
};

export default PageHOC(
  JoinBattle,
  <>Join <br /> a Battle</>,
  <>Join already existing battles</>,
);

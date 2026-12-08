import React from 'react';
import { useNavigate } from 'react-router-dom';

import CustomButton from './CustomButton';
import { getAssets } from '../assets/assetStore';
import styles from '../styles';

/**
 * 开房后的等待画面：显示房间名、双方头像和「等待对手」，等的时候可以先去选战场，也可以取消房间。
 * 对战改造第 4 步（10-27）加了 match（房间）、nickname（自己的昵称）、onCancel / cancelling（取消房间）
 */
const GameLoad = ({ match, nickname, onCancel, cancelling }) => {
  const navigate = useNavigate();
  const { player01, player02 } = getAssets().ui; // 头像可以来自资源服务

  return (
    <div className={`${styles.flexBetween} ${styles.gameLoadContainer}`}>
      <div className={`${styles.gameLoadBtnBox} gap-4`}>
        <CustomButton
          title="Choose Battleground"
          handleClick={() => navigate('/battleground')}
          restStyles="mt-6"
        />
        {onCancel && (
          <CustomButton
            title={cancelling ? '取消中…' : '取消房间'}
            handleClick={cancelling ? undefined : onCancel}
            restStyles="mt-6"
          />
        )}
      </div>

      <div className={`flex-1 ${styles.flexCenter} flex-col`}>
        <h1 className={`${styles.headText} text-center`}>
          Waiting for a <br /> worthy opponent ......
        </h1>

        <p className={styles.gameLoadText}>
          {match ? `房间「${match.name}」（#${match.id}）已开好，带着 8 张卡等人加入。有人加入就马上开始、每回合只有 30 秒出牌，等的时候别切到别的页面。` : ''}
          Protip: while you are waiting, choose your preferred battleground
        </p>

        <div className={styles.gameLoadPlayersBox}>
          <div className={`${styles.flexCenter} flex-col`}>
            <img src={player01} className={styles.gameLoadPlayerImg} />
            <p className={styles.gameLoadPlayerText}>{nickname}</p>
          </div>

          <h2 className={styles.gameLoadVS}>VS</h2>
          <div className={`${styles.flexCenter} flex-col`}>
            <img src={player02} className={styles.gameLoadPlayerImg} />
            <p className={styles.gameLoadPlayerText}>
              ????????
            </p>
          </div>

        </div>
      </div>

    </div>
  );
};

export default GameLoad;

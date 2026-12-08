import React from 'react';
import Tilt from 'react-parallax-tilt';

import styles from '../styles';
import { getAssets } from '../assets/assetStore';
/*
const generateRandomCardImage = () => allCards[Math.floor(Math.random() * (allCards.length - 1))];

const img1 = generateRandomCardImage();
const img2 = generateRandomCardImage();

const Card = ({ card, title, restStyles, cardRef, playerTwo }) => (
  <Tilt>
    <div ref={cardRef} className={`${styles.cardContainer} ${restStyles}`}>
      <img src={playerTwo ? img2 : img1} alt="ace_card" className={styles.cardImg} />

      <div className={`${styles.cardPointContainer} sm:left-[21.2%] left-[22%] ${styles.flexCenter}`}>
        <p className={`${styles.cardPoint} text-yellow-400`}>{card.att}</p>
      </div>
      <div className={`${styles.cardPointContainer} sm:right-[14.2%] right-[15%] ${styles.flexCenter}`}>
        <p className={`${styles.cardPoint} text-red-700`}>{card.def}</p>
      </div>

      <div className={`${styles.cardTextContainer} ${styles.flexCenter}`}>
        <p className={styles.cardText}>{title}</p>
      </div>
    </div>
  </Tilt>
);

export default Card;
*/

// 随机挑卡面的逻辑搬到了 assets/assetStore.js（公式不变），卡牌列表可以来自资源服务

/**
 * 卡牌：显示卡面图片、攻击、防御和名字，鼠标移上去有 3D 倾斜效果。
 * playerTwo 为 true 时用对手的卡面；cardRef 挂在卡牌上，爆炸特效靠它定位。
 */
const Card = ({ card, title, restStyles, cardRef, playerTwo }) => {
  const { img1, img2 } = getAssets().cardImages;

  return (
    <Tilt>
      <div ref={cardRef} className={`${styles.cardContainer} ${restStyles}`}>
        <img src={playerTwo ? img2 : img1} alt="card" className={styles.cardImg} />
        <div className={`${styles.cardPointContainer} sm:left-[21.2%] left-[22%] ${styles.flexCenter}`}>
          <p className={`${styles.cardPoint} text-yellow-400`}>{card.att}</p>
        </div>
        <div className={`${styles.cardPointContainer} sm:right-[14.2%] right-[15%] ${styles.flexCenter}`}>
          <p className={`${styles.cardPoint} text-red-700`}>{card.def}</p>
        </div>
        <div className={`${styles.cardTextContainer} ${styles.flexCenter}`}>
          <p className={styles.cardText}>{title}</p>
        </div>
      </div>
    </Tilt>
  );
};

export default Card;

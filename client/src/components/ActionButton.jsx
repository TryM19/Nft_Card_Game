import React from 'react';
import styles from '../styles';

/** 对战页的出招按钮：显示攻击或防御图标，点击时调用 handleClick */
const ActionButton = ({ imgUrl, handleClick, restStyles }) => {
  return (
    <div
      className={`${styles.gameMoveBox} ${styles.flexCenter} ${styles.glassEffect} ${restStyles}`}
      onClick={handleClick}
    >
      <img src={imgUrl} alt="action_img" className={styles.gameMoveIcon}></img>
    </div>
  );
};

export default ActionButton;

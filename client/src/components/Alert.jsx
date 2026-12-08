import React from 'react';

import { AlertIcon } from '../assets';
import styles from '../styles';

/** 页面顶部的提示条：type 决定颜色和图标（info / success / failure），message 是提示文字 */
const Alert = ({ type, message }) => {
  return (
    <div className={`${styles.alertContainer} ${styles.flexCenter}`}>
      <div className={`${styles.alertWrapper} ${styles[type]}`}>

        <AlertIcon type={type} />{message}

      </div>
    </div>
  );
};

export default Alert;

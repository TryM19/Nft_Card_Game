/**
 * CustomButton —— 全站统一样式的按钮组件
 * 职责：把项目主色调按钮样式（styles.btn）封装起来，避免每处重复写 Tailwind 类名。
 *
 * @param {string} title        按钮文案
 * @param {Function} handleClick 点击回调（通常是发起合约交易或页面跳转）
 * @param {string} restStyles   额外的 Tailwind 类名，用于覆盖/追加间距等样式（如 "mt-6"）
 *
 * 显式声明 type="button"，防止在 <form> 内被当作 submit 触发页面刷新。
 */
import React from 'react';

import styles from '../styles';

const CustomButton = ({ title, handleClick, restStyles }) => (
  <button
    type="button"
    className={`${styles.btn} ${restStyles}`}
    onClick={handleClick}
  >
    {title}
  </button>
);

export default CustomButton;

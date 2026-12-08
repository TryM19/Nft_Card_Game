import React from 'react';

import styles from '../styles';
import { utf8Bytes } from '../chain/format';

/**
 * 带标签的文本输入框。
 * 对战改造第 4 步（10-27）：原来只允许字母和数字；新合约的昵称、房间名可以用中文、符号、表情，
 * 只限制长度（按 UTF-8 字节数，默认最多 96 字节，一个汉字 3 字节），超长的输入直接忽略
 */
const CustomInput = ({ label, placeHolder, value, handleValueChange, maxBytes = 96 }) => (
  <>
    <label htmlFor="name" className={styles.label}>{label}</label>
    <input
      type="text"
      placeholder={placeHolder}
      value={value}
      onChange={(e) => {
        if (utf8Bytes(e.target.value) <= maxBytes) handleValueChange(e.target.value);
      }}
      className={styles.input}
    />
  </>
);

export default CustomInput;

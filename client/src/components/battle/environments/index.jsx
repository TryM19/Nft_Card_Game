/**
 * 按场景挑 3D 环境（UI 重构 3.1，2026-11-09）：场景数据在 ../scenes.js，这里只管「这个场景用哪个环境组件」。
 * 11-10：仙山的环境拆成 xianshan/ 文件夹（台子、华表、石峰、云和仙鹤各一个文件）。
 * 11-16：接入江湖客栈的漆木棋盒、灯笼、四角茶具与大堂。
 */
import React from 'react';

import XianshanEnvironment from './xianshan';
import KezhanEnvironment from './kezhan';

const ENVIRONMENTS = {
  xianshan: XianshanEnvironment,
  kezhan: KezhanEnvironment,
};

/** 画出这个场景的环境；没有对应环境的场景先用仙山的 */
const SceneEnvironment = ({ scene }) => {
  const Environment = ENVIRONMENTS[scene.id] ?? XianshanEnvironment;
  return <Environment scene={scene} />;
};

export default SceneEnvironment;

/**
 * 「灵契仙山」场景的 3D 环境（UI 重构 3.1，11-09 先做了一版；11-10 用户：建模太简陋，再细致一些 → 全部重做细节；
 * 11-10 用户：还要再细 → 第二次细化）
 * 用户 11-09 选的布局：云海上的一座浮空石台，中间刻着五行阵（阵在 ../../magicCircle.jsx），远处一圈元素柱。
 *   - Terrace：三层汉白玉圆台（参照天坛圜丘，立面刻云纹、拐角压暗）、青石板台面、金线、我方 / 对方弧线、
 *     三层栏杆、左右两道大台阶、台子下面的山石
 *   - ElementPillars：远处半圈五根元素华表（须弥座、盘云柱身、云板、承露盘、五行玉珠）
 *   - Censers：大台阶口两边的青铜鼎和香烟；Petals：台子外面一圈飘落的桃花瓣
 *   - Peaks：四周从云海里长出来的一簇簇石峰。11-13 用户「拿掉小石峰」（低多边形的样子和全景远景不搭），
 *     不再画；Peaks.jsx 留着，要加回来就把引入和 <Peaks /> 加回去（云团那边见 Sky.jsx 的 puffLayout）
 *   - CloudSea / CloudPuffs：脚下流动的云海、一团团的云；Cranes：两只绕着台子飞的仙鹤
 *   - SceneAtmosphere：雾、天光、太阳（投影子）、补光；全景环境反射由 PanoramaEnvironment 提供
 *   - Panorama（11-13）：最远处一圈全景（即梦生成的 720° 全景图），也用作玉石、铜件等材质的环境反射
 * 镜头是从我这边斜着往下看（BattleScene 的 BattleCamera），天空基本看不到，画面里是台子和四周的云海、石峰。
 * 几何形状由代码构建；台面、汉白玉、山岩、青铜、云团、花瓣和仙鹤已接入即梦贴图，来源见 assets/scenes/来源.md。
 */
import React, { useState } from 'react';

import { SceneAtmosphere } from '../common';
import ElementPillars from './Huabiao';
import Panorama, { PanoramaEnvironment } from './Panorama';
import { Censers, Petals } from './Props';
import { CloudPuffs, CloudSea, Cranes } from './Sky';
import Terrace from './Terrace';

// 云海从离台子中心多远开始变透明、到多远完全透明（再往外就是全景远景）；画面里看得到的地面大约到 20
const CLOUD_FADE = [11, 17];

/** 灵契仙山：雾和灯光、全景远景、云海、台子、华表、铜鼎、云团、仙鹤、花瓣 */
const XianshanEnvironment = ({ scene }) => {
  const [panoramaReady, setPanoramaReady] = useState(false);

  return (
    <group>
      <SceneAtmosphere scene={scene} withEnvironment={!panoramaReady} />
      <PanoramaEnvironment intensity={scene.light.env} onReady={setPanoramaReady} />
      <Panorama />
      <CloudSea scene={scene} fade={CLOUD_FADE} />
      <Terrace scene={scene} />
      <ElementPillars scene={scene} />
      <Censers />
      <CloudPuffs />
      <Cranes />
      <Petals />
    </group>
  );
};

export default XianshanEnvironment;

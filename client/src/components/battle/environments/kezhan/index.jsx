/**
 * 江湖客栈环境入口：加载即梦胡桃木和朱红漆，组合棋盒、灯笼、四角茶具和大堂木构。
 * 地面贴近原来的 y=0，法阵、手牌与角色继续使用统一战场坐标；原图完整保存在 art-src。
 */
import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';

import walnutUrl from '../../../../assets/scenes/kezhan-walnut-tile.png';
import lacquerUrl from '../../../../assets/scenes/kezhan-red-lacquer-tile.png';
import { SceneAtmosphere } from '../common';
import ChessBox from './ChessBox';
import { CornerProps, Lanterns } from './Props';
import Room from './Room';

/** 原图带少量透明留边，UV 缩进 3% 采样中心材质；不改动原图像素。 */
const loadMaterialTexture = (url) => {
  const texture = new THREE.TextureLoader().load(url);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.repeat.set(0.94, 0.94);
  texture.offset.set(0.03, 0.03);
  return texture;
};

/** 暖灯客栈：中央棋盒承托五行阵，四周的木构留出完整的行走地面。 */
const KezhanEnvironment = ({ scene }) => {
  // 两张贴图只随环境挂载加载一次，离开场景后释放显存。
  const textures = useMemo(() => ({
    walnut: loadMaterialTexture(walnutUrl),
    lacquer: loadMaterialTexture(lacquerUrl),
  }), []);

  // 释放当前环境持有的纹理，不影响另一个场景的缓存。
  useEffect(() => () => {
    textures.walnut.dispose();
    textures.lacquer.dispose();
  }, [textures]);

  return (
    <group>
      <SceneAtmosphere scene={scene} />
      <Room walnut={textures.walnut} lacquer={textures.lacquer} />
      <ChessBox walnut={textures.walnut} lacquer={textures.lacquer} />
      <CornerProps lacquer={textures.lacquer} />
      <Lanterns walnut={textures.walnut} />
    </group>
  );
};

export default KezhanEnvironment;

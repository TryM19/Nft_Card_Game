/**
 * 客栈大堂的远处木构：地板、木梁、二层栏杆、夜色窗格与酒坛柜。
 * 重复木条合成几何体减少绘制次数；大堂外沿放到角色最大行走坐标 ±19 之外。
 */
import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';

import { mergeParts, part, placed } from '../common';

/** 将墙面、梁柱、窗格和栏杆合成一组胡桃木零件。 */
const roomTimber = () => {
  const pieces = [];

  /** 把一根木条放到大堂，几何体随后与其他木条合并。 */
  const beam = (position, size) => {
    pieces.push(part(new THREE.BoxGeometry(...size), { matrix: placed(position) }));
  };

  // 后墙与侧墙处在主要镜头远端，围出室内轮廓。
  beam([0, 2.6, -22], [44, 6, 0.4]);
  beam([-22, 2.6, 0], [0.4, 6, 44]);
  beam([22, 2.6, 0], [0.4, 6, 44]);

  for (let x = -20; x <= 20; x += 5) {
    beam([x, 3.5, -20], [0.42, 7, 0.42]);
    beam([x, 5.5, -20], [4.8, 0.32, 0.5]);
  }

  // 后方二楼回廊、横杆与一排窗棂。
  beam([0, 3.7, -19], [42, 0.28, 3]);
  beam([0, 4.9, -17.65], [42, 0.18, 0.18]);
  beam([0, 4, -17.65], [42, 0.16, 0.18]);

  for (let x = -20; x <= 20; x += 0.8) {
    beam([x, 4.45, -17.65], [0.085, 0.9, 0.085]);
  }

  for (const center of [-15, -7.5, 0, 7.5, 15]) {
    beam([center, 2.1, -21.65], [4.5, 0.14, 0.18]);

    for (let i = -2; i <= 2; i += 1) {
      beam([center + i * 0.9, 2.1, -21.55], [0.08, 2.7, 0.18]);
    }
  }

  return mergeParts(pieces);
};

/** 大堂提供与原点击平面贴近的地板，小人走到棋台外也有落脚处。 */
const Room = ({ walnut, lacquer }) => {
  const timber = useMemo(roomTimber, []);

  // 木构只在当前环境存在时占用显存。
  useEffect(() => () => timber.dispose(), [timber]);

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.035, 0]} receiveShadow>
        <planeGeometry args={[90, 90]} />
        <meshStandardMaterial map={walnut} color="#76563C" roughness={0.85} />
      </mesh>
      <mesh geometry={timber} receiveShadow castShadow>
        <meshStandardMaterial map={walnut} color="#9D774F" roughness={0.78} />
      </mesh>
      {[-15, -7.5, 0, 7.5, 15].map((x) => (
        <mesh key={x} position={[x, 2.1, -21.72]}>
          <planeGeometry args={[4.5, 2.7]} />
          <meshStandardMaterial color="#1F3440" emissive="#243A45" emissiveIntensity={0.2} roughness={0.9} />
        </mesh>
      ))}
      <mesh position={[14, 0.8, -16.3]} receiveShadow castShadow>
        <boxGeometry args={[5.4, 1.65, 1.9]} />
        <meshStandardMaterial map={lacquer} color="#683B2A" roughness={0.68} />
      </mesh>
      {[12.3, 13.4, 14.5, 15.6].map((x) => (
        <group key={x} position={[x, 2.1, -16.3]}>
          <mesh scale={[0.37, 0.5, 0.37]} castShadow>
            <sphereGeometry args={[1, 20, 16]} />
            <meshStandardMaterial color="#664630" roughness={0.55} />
          </mesh>
          <mesh position={[0, 0.43, 0]}>
            <cylinderGeometry args={[0.22, 0.24, 0.09, 16]} />
            <meshStandardMaterial map={lacquer} color="#AA4B32" roughness={0.8} />
          </mesh>
        </group>
      ))}
    </group>
  );
};

export default Room;

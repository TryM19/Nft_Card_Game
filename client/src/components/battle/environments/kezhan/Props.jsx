/**
 * 客栈的暖光红灯笼和四角茶具铜钱：灯纸自身发光，铜钱为带方孔的立体几何体。
 * 摆件集中在棋台边角，灯柱放在外侧，避开中央五行阵与双方手牌。
 */
import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';

const BRASS = '#C39A58';
const CORNERS = [[-7, -6.5], [7, -6.5], [-7, 6.5], [7, 6.5]];
const LANTERNS = [[-7.35, -6.4], [7.35, -6.4], [-7.35, 4], [7.35, 4]];

/** 做一枚真方孔铜钱，翻到地面后孔中能露出木纹。 */
const coinGeometry = () => {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, 0.22, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.moveTo(-0.065, -0.065);
  hole.lineTo(-0.065, 0.065);
  hole.lineTo(0.065, 0.065);
  hole.lineTo(0.065, -0.065);
  hole.closePath();
  shape.holes.push(hole);
  return new THREE.ExtrudeGeometry(shape, {
    depth: 0.035,
    bevelEnabled: true,
    bevelSegments: 1,
    steps: 1,
    bevelSize: 0.008,
    bevelThickness: 0.006,
    curveSegments: 24,
  });
};

/** 铜钱侧面带一点厚度，上面有一圈浅浮雕。 */
const Coin = ({ geometry, position, turn = 0 }) => (
  <group position={position} rotation={[0, turn, 0]}>
    <mesh geometry={geometry} rotation={[-Math.PI / 2, 0, 0]} castShadow>
      <meshStandardMaterial color={BRASS} roughness={0.35} metalness={0.75} />
    </mesh>
    <mesh position={[0, 0.046, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <torusGeometry args={[0.177, 0.012, 6, 24]} />
      <meshStandardMaterial color="#E0BA73" roughness={0.3} metalness={0.7} />
    </mesh>
  </group>
);

/** 四角各摆一个红漆茶碗和三枚铜钱，形体低矮，不遮住游戏内容。 */
export const CornerProps = ({ lacquer }) => {
  const geometry = useMemo(coinGeometry, []);

  // 同一枚钱的几何体在四角共用，离开场景后一起释放。
  useEffect(() => () => geometry.dispose(), [geometry]);

  return CORNERS.map(([x, z], index) => (
    <group key={index} position={[x, 0, z]} rotation={[0, index * 0.7, 0]}>
      <mesh position={[0, 0.16, 0]} castShadow>
        <cylinderGeometry args={[0.28, 0.16, 0.32, 32]} />
        <meshStandardMaterial map={lacquer} color="#BA6550" metalness={0.12} roughness={0.28} />
      </mesh>
      <mesh position={[0, 0.325, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.245, 32]} />
        <meshStandardMaterial color="#462410" metalness={0.15} roughness={0.2} />
      </mesh>
      <mesh position={[0, 0.33, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.268, 0.023, 8, 32]} />
        <meshStandardMaterial color={BRASS} metalness={0.7} roughness={0.28} />
      </mesh>
      <Coin geometry={geometry} position={[0.55, 0.015, 0.06]} turn={0.3} />
      <Coin geometry={geometry} position={[0.89, 0.015, 0.34]} turn={0.7} />
      <Coin geometry={geometry} position={[0.62, 0.07, 0.16]} turn={0.9} />
    </group>
  ));
};

/** 一盏外露灯纸的红灯笼：金属骨架压在发光纸面外面，底下垂短流苏。 */
const Lantern = ({ position }) => (
  <group position={position}>
    <mesh scale={[0.62, 0.76, 0.62]}>
      <sphereGeometry args={[1, 32, 20]} />
      <meshStandardMaterial color="#D45530" emissive="#E46921" emissiveIntensity={0.65} roughness={0.75} />
    </mesh>
    {[-1, 1].map((sign) => (
      <mesh key={sign} position={[0, sign * 0.66, 0]}>
        <cylinderGeometry args={[0.29, 0.29, 0.13, 12]} />
        <meshStandardMaterial color={BRASS} metalness={0.65} roughness={0.35} />
      </mesh>
    ))}
    {[0, 1, 2, 3].map((rib) => (
      <mesh key={rib} rotation={[0, rib * Math.PI / 4, 0]} scale={[0.62, 0.76, 0.62]}>
        <torusGeometry args={[1.005, 0.012, 4, 40]} />
        <meshStandardMaterial color="#B27A38" metalness={0.45} roughness={0.55} />
      </mesh>
    ))}
    <mesh position={[0, -1.02, 0]}>
      <cylinderGeometry args={[0.045, 0.09, 0.5, 10]} />
      <meshStandardMaterial color="#9B2C20" roughness={0.85} />
    </mesh>
    <pointLight position={[0, -0.1, 0]} color="#FFC575" intensity={7} distance={11} decay={2} />
  </group>
);

/** 四根木灯柱由完整横梁连接，提供客栈一角的空间感。 */
export const Lanterns = ({ walnut }) => (
  <group>
    {LANTERNS.map(([x, z], index) => (
      <group key={index} position={[x, 0, z]}>
        <mesh position={[0, 1.7, 0]} castShadow>
          <boxGeometry args={[0.28, 3.4, 0.28]} />
          <meshStandardMaterial map={walnut} color="#A77B50" roughness={0.75} />
        </mesh>
        <mesh position={[0, 0.25, 0]}>
          <boxGeometry args={[0.6, 0.5, 0.6]} />
          <meshStandardMaterial color="#594632" roughness={0.9} />
        </mesh>
        <Lantern position={[x > 0 ? -0.65 : 0.65, 2.55, 0]} />
      </group>
    ))}
    <mesh position={[0, 3.35, -6.4]} castShadow>
      <boxGeometry args={[15, 0.24, 0.34]} />
      <meshStandardMaterial map={walnut} color="#B88E5F" roughness={0.7} />
    </mesh>
  </group>
);

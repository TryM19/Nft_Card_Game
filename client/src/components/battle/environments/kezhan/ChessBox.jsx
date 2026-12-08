/**
 * 客栈中央的低矮漆木棋盒：即梦胡桃木面、红漆侧板、黄铜包角和回字雕饰。
 * 棋面最高为 y=-0.008，低于法阵底图 y=0.002；边缘避开手牌、废弃区与角色起点。
 */
import React from 'react';

const BRASS = '#C39A58';

// 棋盒的四根边条：[x、z、宽、深]，只隆起约 0.05，保持周边的行走连贯。
const EDGES = [
  [0, -7.7, 16.6, 0.32],
  [0, 7.7, 16.6, 0.32],
  [-8.15, 0, 0.32, 15.1],
  [8.15, 0, 0.32, 15.1],
];

/** 统一的小方块零件，接收尺寸、位置和材质，供边条与包角复用。 */
const Block = ({ position, size, map, color, metalness = 0, roughness = 0.55 }) => (
  <mesh position={position} receiveShadow castShadow>
    <boxGeometry args={size} />
    <meshStandardMaterial map={map} color={color} metalness={metalness} roughness={roughness} />
  </mesh>
);

/** 一段压在红漆上的回字纹，轮廓由短黄铜条构成。 */
const KeyOrnament = ({ x, z, turn }) => (
  <group position={[x, 0.065, z]} rotation={[0, turn, 0]}>
    <Block position={[0, 0, 0]} size={[0.62, 0.016, 0.035]} color={BRASS} metalness={0.7} />
    <Block position={[-0.29, 0, 0.13]} size={[0.035, 0.016, 0.27]} color={BRASS} metalness={0.7} />
    <Block position={[0.29, 0, -0.13]} size={[0.035, 0.016, 0.27]} color={BRASS} metalness={0.7} />
    <Block position={[-0.2, 0, 0.25]} size={[0.2, 0.016, 0.035]} color={BRASS} metalness={0.7} />
    <Block position={[0.2, 0, -0.25]} size={[0.2, 0.016, 0.035]} color={BRASS} metalness={0.7} />
  </group>
);

/** 棋盒本体与四角黄铜，中央始终平整，给游戏内容留下清楚的深木色底面。 */
const ChessBox = ({ walnut, lacquer }) => (
  <group>
    <Block position={[0, -0.24, 0]} size={[16.8, 0.46, 15.9]} map={lacquer} color="#813529" />
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.008, 0]} receiveShadow>
      <planeGeometry args={[16.4, 15.5]} />
      <meshStandardMaterial map={walnut} color="#D8B88E" roughness={0.68} />
    </mesh>
    {EDGES.map(([x, z, width, depth]) => (
      <group key={`${x}-${z}`}>
        <Block position={[x, -0.005, z]} size={[width, 0.13, depth]} map={lacquer} color="#D29178" />
        <Block
          position={[x, 0.065, z]}
          size={[width > depth ? width : 0.035, 0.015, width > depth ? 0.035 : depth]}
          color={BRASS}
          metalness={0.7}
        />
      </group>
    ))}
    {[-1, 1].flatMap((sx) => [-1, 1].map((sz) => (
      <group key={`${sx}-${sz}`} position={[sx * 8, 0.073, sz * 7.55]}>
        <Block position={[-sx * 0.22, 0, 0]} size={[0.92, 0.03, 0.2]} color={BRASS} metalness={0.72} />
        <Block position={[0, 0, -sz * 0.22]} size={[0.2, 0.03, 0.92]} color={BRASS} metalness={0.72} />
        <mesh position={[0, 0.023, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.055, 12]} />
          <meshStandardMaterial color="#725126" metalness={0.8} roughness={0.3} />
        </mesh>
      </group>
    )))}
    {[-6, -4.8, -3.6, -2.4, -1.2, 0, 1.2, 2.4, 3.6, 4.8, 6].map((x) => (
      <KeyOrnament key={x} x={x} z={-7.7} turn={0} />
    ))}
  </group>
);

export default ChessBox;

/**
 * 3D 战场里不动的部分（前端美化第 3 步，10-30）：圆台场地、正中的五芒星法阵（出牌区）。
 * 地面接右键（小人走过去）和左键（拿着牌时点在法阵里 = 去放牌），法阵接左键（拿着牌时 = 去放牌）。
 * 我这边的东西用紫色，对面用粉红。
 * 10-30 第二版（用户：出牌区固定在战场中间、用五芒星法阵划定；手牌改扇形）：去掉桌子前面那条虚线出牌区和 16 个牌位底座，加 MagicCircle，桌子改小
 * 10-31（用户：放牌区不要了，出的牌直接摆在五芒星法阵里）：去掉法阵中间的卡池桌面（Table、SlotFrame）
 * 10-31 第二次（用户：右边做一个已用完卡牌的废弃摆放区）：法阵右边的地上加废弃区的框（DiscardZone）
 * 10-31 第三次（用户：我的放战场右下方、对手的放右上方）：改成每方一个框，鼠标移上来时告诉外面（那一摞展开）
 * 11-05（用户：小人整个屏幕都能走）：接右键、左键的地面从圆台换成一块铺得比画面还大的看不见的地面，圆台外面点了也算点地面
 * 11-09（UI 重构 3.1，docs/UI重构-进度.md）：看得见的台面、边上的紫 / 粉光环搬到各个场景的环境里
 *   （environments/，仙山是石台 + 青玉 / 朱红弧线）；这里只留接点击的看不见的地面、法阵、废弃区的框。
 *   MY_COLOR、THEIR_COLOR 不要了，我这边 / 对方的颜色改从场景取（scenes.js 的 colors.me / them）
 */
import React from 'react';

import { getDiscardZoneTexture } from './cardTexture';
import { DISCARD } from './layout';
import MagicCircle from './magicCircle';

// 接点击的那块看不见的地面有多宽（11-05）：比小人能走的范围（坐标绝对值不超过 19）大得多，画面里哪里都点得到
const GROUND_SIZE = 200;

/**
 * 接点击的地面：右键、左键交给外面（11-05 起由这块看不见的大地面接，原来只有圆台接，圆台外面点了没反应）。
 * 11-09（UI 重构 3.1）：看得见的台面和边上的弧线搬到场景环境里了，这里只剩这块看不见的地面
 */
const Floor = ({ onContextMenu, onClick }) => (
  // 完全透明、不写深度，看不见也不挡别的东西，只用来接右键、左键
  <mesh rotation={[-Math.PI / 2, 0, 0]} onContextMenu={onContextMenu} onClick={onClick}>
    <planeGeometry args={[GROUND_SIZE, GROUND_SIZE]} />
    <meshBasicMaterial transparent opacity={0} depthWrite={false} />
  </mesh>
);

/**
 * 一方废弃区地上的框（10-31 第三次改成每方一个）：我的紫色在战场右下方，对手的粉红在右上方（位置见 layout.js 的 DISCARD）。
 * 平铺在地面上一点点；鼠标移上来 / 移开时调 onHover(side, true / false)（那一摞展开 / 收起）；
 * 不接点击，点在上面还是算点地面
 */
const DiscardZone = ({ side, onHover }) => (
  <mesh
    rotation={[-Math.PI / 2, 0, 0]}
    position={[DISCARD.x, 0.01, side === 'them' ? -DISCARD.z : DISCARD.z]}
    onPointerOver={() => onHover?.(side, true)}
    onPointerOut={() => onHover?.(side, false)}
  >
    <planeGeometry args={[DISCARD.halfWidth * 2, DISCARD.halfDepth * 2]} />
    <meshBasicMaterial map={getDiscardZoneTexture(side)} transparent depthWrite={false} toneMapped={false} />
  </mesh>
);

/**
 * 不动的场景：接点击的地面、法阵、双方废弃区的框。
 * scene：这局用的场景（scenes.js，法阵的颜色从这里取，11-09）；circleActive：法阵要不要亮（小人拿着牌）；
 * onGroundContextMenu / onGroundClick：右键 / 左键点地面；
 * onCircleClick：左键点法阵；onDiscardHover(side, over)：鼠标移到 / 移开那一方废弃区的框（10-31 第三次）
 */
const Arena = ({ scene, circleActive, onGroundContextMenu, onGroundClick, onCircleClick, onDiscardHover }) => (
  <group>
    <Floor onContextMenu={onGroundContextMenu} onClick={onGroundClick} />
    <MagicCircle scene={scene} active={circleActive} onClick={onCircleClick} />
    <DiscardZone side="me" onHover={onDiscardHover} />
    <DiscardZone side="them" onHover={onDiscardHover} />
  </group>
);

export default Arena;

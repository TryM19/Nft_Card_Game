/**
 * 3D 卡牌（前端美化第 3 步，10-30）：一张牌是一个自己会飞到目标位置的物体——每一帧朝目标的位置、角度、大小缓动过去，
 * 所以从手牌到小人头顶、从头顶到法阵里，换了目标就是「飞过去」的动画，不用另外写补间。
 * 另外有对手盖了牌时法阵里那一叠扣着的牌（看不出几张）。
 * 10-30 第二版（用户：手牌改成内容面向玩家的扇形）：牌位换成扇形手牌——我的扇面正对镜头；对手的牌面朝着他，我看到统一的牌背，
 * 鼠标放上去时牌往上冒一点、头上出一个小标签写剩下的原生值（链上本来公开）
 * 10-31（用户：桌子不要了，出的牌直接摆在法阵里；亮牌时像把牌甩在牌桌上一样随意摆）：摆法 table 换成 placed——
 *   牌平躺在法阵里；没亮牌时整齐地摆，亮了牌甩到随机的落点和角度（我的牌最多歪约 44°，对手的朝着他、更随意），
 *   换落点时跳一个抛物线；鼠标指着哪张牌告诉外面（onHover，外面显示放大的说明框）
 * 10-31 第二次（用户：右边做一个已用完卡牌的废弃摆放区）：加摆法 discard——原生值用完的牌叠在法阵右边废弃区里自己那半
 * 10-31 第三次（用户：我的放战场右下方、对手的放右上方，鼠标移上去无规则展开）：discard 叠在各自那摞；
 *   spread 为 true 时立起来面朝镜头、放大，从那摞往左摊成两行，每张随手错开、转一点（spreadTransform）
 * 10-31 第四次（用户：散开就能看到卡牌上的内容，不要另外的说明框）：展开改成飞到镜头前、按屏幕像素放大，指针指着的那张再凑近摆正
 * 11-11（UI 重构 3.3）：鼠标指着的牌的描边、对手那叠扣着的牌底下的光，从写死的紫色 / 粉红改成跟着场景（cardTexture 的 cardColors：
 *   描边是金色，光是对方的标记色）；卡面、牌背本身的样子在 cardTexture.js 里换成了玉框黑漆
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

import { cardColors, createLabelTexture, getCardBackTexture, getSealTexture } from './cardTexture';
import {
  CARD_HEIGHT, CARD_WIDTH, CIRCLE_CARD_Y, CIRCLE_SLOT_X, CIRCLE_SLOT_Z, DISCARD, MY_HAND, seededRandoms, THEIR_HAND,
} from './layout';

/**
 * 一边扇形手牌的坐标系：right（扇面上往右）、up（扇面上往上）、normal（牌面朝的方向）、扇心的位置，和这一边的扇形参数。
 * 我的扇面正对镜头；对手的转 180° 摆在对面，牌面朝着他（我看到牌背）
 */
const handFrame = (side) => {
  const hand = side === 'them' ? THEIR_HAND : MY_HAND;
  const sign = side === 'them' ? -1 : 1;
  const right = new THREE.Vector3(sign, 0, 0);
  const up = new THREE.Vector3(0, Math.cos(hand.tilt), -sign * Math.sin(hand.tilt));
  const normal = new THREE.Vector3().crossVectors(right, up);
  const pivot = new THREE.Vector3(0, hand.center.y, hand.center.z).addScaledVector(up, -hand.radius);
  return { right, up, normal, pivot, hand };
};

const HAND_FRAMES = { me: handFrame('me'), them: handFrame('them') };
// 鼠标放上去时手牌往外冒多少：我的冒得多（好看清、好点），对手的冒一点
const HAND_LIFT = { me: 0.24, them: 0.12 };
// 小人要去拿的那张（选中的牌）：比别的牌高出一截、稍微放大（10-30 第三版）
const RAISE_LIFT = 0.62;
const RAISE_SCALE = 1.1;
// 小人头顶上的牌：斜着朝向镜头，一上一下轻轻飘
const CARRY_HEIGHT = 2.05;
const CARRY_ANGLE = -0.6;
const CARRY_SCALE = 0.72;

// 摆在法阵里的牌（10-31）：大小；一张比一张高一点点，甩出去叠在一起时不会互相闪
const PLACED_SCALE = 1;
const PLACED_LAYER = 0.006;
// 没亮牌时整齐地摆，只带一点自然的歪（弧度）
const NEAT_TURN = 0.1;
// 亮了牌甩出去：落点在落牌位置左右、前后最多偏多少。
// 10-31 第二次（用户：打出的牌可以随意分开一点）：左右 0.35 → 0.22、前后 0.25 → 0.28，加上落牌位置拉开，两张牌最多只擦到一点边
const TOSS_SHIFT = { x: 0.22, z: 0.28 };
// 我的牌最多歪多少（用户定的：以牌心为轴，底边左右偏移不超过转 90° 时的 70%，也就是 sin(角度) ≤ 0.7，约 44°），牌上的字还读得清
const MY_TOSS_TURN = Math.asin(0.7);
// 对手的牌朝着他（我这边看是倒着的），可以更随意：在 180° 左右各歪 1.22 弧度（约 70°）以内
const THEIR_TOSS_TURN = 1.22;
// 甩牌动画：换了落点（刚放进法阵、亮牌被甩出去）时，0.5 秒里多跳一个抛物线的高度
const TOSS_TIME = 0.5;
const TOSS_HEIGHT = 0.9;

// 废弃区里的牌（10-31 第二次）：比打出的牌小一点；每张随机歪一点（弧度）、左右错开一点，叠成乱一点的一摞
// （10-31 第三次框改窄成 1.2，左右错开 0.12 → 0.1）
const DISCARD_SCALE = 0.9;
const DISCARD_TURN = 0.25;
const DISCARD_JITTER = 0.1;
// 废弃区展开时（10-31 第四次）：指针正指着的那张离镜头再近多少（0.85 = 近 15%，看起来大 18%）、后面的牌每张往前挪多少
const SPREAD_FRONT = 0.85;
const SPREAD_LAYER = 0.02;

const euler = new THREE.Euler();
const flat = new THREE.Euler(0, 0, 0, 'YXZ'); // 平躺的牌：先放平（绕 x 转 -90°），再绕竖直方向转（10-31）
const cardUp = new THREE.Vector3();
const cardRight = new THREE.Vector3();
const basis = new THREE.Matrix4();
const viewRay = new THREE.Vector3();
const viewForward = new THREE.Vector3();
const spinTurn = new THREE.Quaternion();
const Z_AXIS = new THREE.Vector3(0, 0, 1);

/**
 * 屏幕上一点（NDC，-1 ~ 1）沿视线、离镜头 depth（沿镜头正前方量）的世界坐标，写进 out 并返回（10-31 第四次）。
 * 用镜头现在的投影（带 setViewOffset 的平移）反投影，所以和画面上看到的位置对得上
 */
export const pointAtDepth = (ndcX, ndcY, depth, camera, out) => {
  viewRay.set(ndcX, ndcY, 0.5).unproject(camera).sub(camera.position).normalize();
  viewForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
  return out.copy(camera.position).addScaledVector(viewRay, depth / viewRay.dot(viewForward));
};

/** 牌在屏幕上要 heightPx 像素高时，离镜头多远（沿镜头正前方量）；size 是画面大小（10-31 第四次） */
export const depthForHeight = (heightPx, camera, size) => {
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  return (CARD_HEIGHT * size.height) / (2 * tan * heightPx);
};

/**
 * 扇形里一张牌的位置和角度，写进 out：沿扇面转 angle（见 layout.js 的 fanLayout），牌顶朝外；
 * 越靠右的稍微靠前一点（重叠的地方右边的牌压着左边的）；lift 是往外冒的距离（鼠标放上去、被选中），grow 是放大倍数
 */
const handTransform = (side, angle, lift, grow, out) => {
  const { right, up, normal, pivot, hand } = HAND_FRAMES[side];
  cardUp.copy(right).multiplyScalar(Math.sin(angle)).addScaledVector(up, Math.cos(angle));
  cardRight.copy(right).multiplyScalar(Math.cos(angle)).addScaledVector(up, -Math.sin(angle));
  const layer = (angle / hand.spread + 6) * 0.004 + (lift ? 0.08 : 0);
  out.position.copy(pivot).addScaledVector(cardUp, hand.radius + lift).addScaledVector(normal, layer);
  out.quaternion.setFromRotationMatrix(basis.makeBasis(cardRight, cardUp, normal));
  out.scale = hand.scale * grow;
};

/**
 * 「回合号 + 哪一方 + 第几格」→ 4 个固定的随机数（10-31）：牌甩出去的落点和角度不会每次渲染都变。
 * 三样拼成一个正整数当种子（seededRandoms 10-31 第四次挪到 layout.js）
 */
const tossRandoms = (round, side, slot) => {
  const seed = (round * 2 + (side === 'them' ? 1 : 0)) * CIRCLE_SLOT_X.length + slot + 1;
  return seededRandoms(seed);
};

/**
 * 「哪一方 + 第几张牌」→ 4 个固定的随机数（10-31 第二次）：废弃区里这张牌歪多少、错开多少，别的牌进来时它不变。
 * 种子用负数，和甩牌的种子不重
 */
const discardRandoms = (side, index) => seededRandoms(-((side === 'them' ? 8 : 0) + index + 1));

/**
 * 摆在法阵里的一张牌的位置和角度，写进 out（10-31）：side 那一方的第 slot 个落牌位置，平躺，
 * 牌顶朝对面（我这边看是正的）；对手的转 180°，牌顶朝我、牌面朝着他。
 * 没亮牌（tossed 是 false）时整齐地摆、只带一点自然的歪；亮了牌甩到随机的落点和角度（随机数见 tossRandoms）
 */
export const placedTransform = ({ side, slot, round, tossed }, out) => {
  const sign = side === 'them' ? -1 : 1;
  const [neat, shiftX, shiftZ, turn] = tossRandoms(round, side, slot);
  let x = sign * CIRCLE_SLOT_X[slot];
  let z = sign * CIRCLE_SLOT_Z;
  let angle = sign > 0 ? 0 : Math.PI;

  if (tossed) {
    x += (shiftX * 2 - 1) * TOSS_SHIFT.x;
    z += (shiftZ * 2 - 1) * TOSS_SHIFT.z;
    angle += (turn * 2 - 1) * (sign > 0 ? MY_TOSS_TURN : THEIR_TOSS_TURN);
  } else {
    angle += (neat * 2 - 1) * NEAT_TURN;
  }

  // 对面那半的牌整个比我这半的高一层，叠在一起时也不会闪
  const layer = (slot + (sign > 0 ? 0 : CIRCLE_SLOT_X.length)) * PLACED_LAYER;
  out.position.set(x, CIRCLE_CARD_Y + layer, z);
  out.quaternion.setFromEuler(flat.set(-Math.PI / 2, angle, 0));
  out.scale = PLACED_SCALE;
};

/**
 * 废弃区里的一张牌的位置和角度，写进 out（10-31 第二次）：side 那一方那摞（10-31 第三次：我的在右下方、对手的在右上方），牌面朝上平躺，
 * 我的牌顶朝对面，对手的转 180°（牌面朝着他）。rank 是这一方第几张用完的牌（按序号排），count 是一共几张：
 * 沿前后叠成一摞、整摞居中，后面的压着前面的；index（这张是第几张牌）决定它随机歪多少、左右错开多少
 */
const discardTransform = ({ side, index, rank, count }, out) => {
  const sign = side === 'them' ? -1 : 1;
  const [shiftX, turn] = discardRandoms(side, index);
  const x = DISCARD.x + (shiftX * 2 - 1) * DISCARD_JITTER;
  const z = sign * (DISCARD.z + (rank - (count - 1) / 2) * DISCARD.step);
  const angle = (sign > 0 ? 0 : Math.PI) + (turn * 2 - 1) * DISCARD_TURN;

  out.position.set(x, CIRCLE_CARD_Y + rank * PLACED_LAYER, z);
  out.quaternion.setFromEuler(flat.set(-Math.PI / 2, angle, 0));
  out.scale = DISCARD_SCALE;
};

/**
 * 废弃区展开时一张牌的位置和角度，写进 out（10-31 第四次改成跟着镜头）：placement.spread 是 BattleScene 用 layout.js 的
 * spreadSlots 算好的 { ndcX, ndcY 屏幕位置, heightPx 牌在屏幕上多高, spin 歪多少, front 指针正指着它 }；
 * 按现在的镜头算出离镜头多远、摆在视线上哪里，牌面正对镜头，所以多大、在哪都和屏幕对得上。
 * 指针正指着的那张再近一点（看起来更大）、摆正，压在别的牌上面；其余后面的牌每张往前挪一点，叠到一起时不闪
 */
const spreadTransform = ({ spread, rank }, { camera, size }, out) => {
  let depth = depthForHeight(spread.heightPx, camera, size);
  depth = spread.front ? depth * SPREAD_FRONT : depth - rank * SPREAD_LAYER;

  pointAtDepth(spread.ndcX, spread.ndcY, depth, camera, out.position);
  spinTurn.setFromAxisAngle(Z_AXIS, spread.front ? 0 : spread.spin);
  out.quaternion.copy(camera.quaternion).multiply(spinTurn);
  out.scale = 1;
};

/**
 * 按摆法算出目标位置、角度、大小，写进 out（{ position, quaternion, scale }）：
 *   { kind: 'hand', side, angle, raised }：side 是 'me' / 'them' 的扇形手牌，角度 angle；
 *     raised（小人要去拿的那张）比别的牌高出一截、放大一点；hovered 时往外冒一点
 *   { kind: 'placed', side, slot, round, tossed }（10-31，代替原来的 table）：摆在法阵里那一方的第 slot 个落牌位置，
 *     round 是哪一回合出的牌，tossed 是亮了牌、甩出去了（见 placedTransform）
 *   { kind: 'discard', side, index, rank, count, spread }（10-31 第二次）：废弃区里那一方那摞的第 rank 张（见 discardTransform）；
 *     spread 不是空的时候那一摞正展开着（10-31 第四次，见 spreadTransform）
 *   { kind: 'carried' }：小人头顶，carrier 是小人的位置 { x, z }；用时间上下飘
 * frame 是 useFrame 拿到的 { clock, camera, size }（10-31 第四次：展开的废弃牌要按镜头摆）
 */
const transformOf = (placement, carrier, frame, hovered, out) => {
  switch (placement.kind) {
    case 'placed':
      placedTransform(placement, out);
      break;

    case 'discard':
      if (placement.spread) spreadTransform(placement, frame, out);
      else discardTransform(placement, out);

      break;

    case 'carried':
      out.position.set(carrier?.x ?? 0, CARRY_HEIGHT + Math.sin(frame.clock.elapsedTime * 3) * 0.04, carrier?.z ?? 0);
      out.quaternion.setFromEuler(euler.set(CARRY_ANGLE, 0, 0));
      out.scale = CARRY_SCALE;
      break;

    default: {
      const side = placement.side ?? 'me';

      if (placement.raised) handTransform(side, placement.angle, RAISE_LIFT, RAISE_SCALE, out);
      else handTransform(side, placement.angle, hovered ? HAND_LIFT[side] : 0, 1, out);
    }
  }
};

/** 对手手牌头上的小标签：深色圆角底、白字，写这张牌剩下的点数；文字变了就重画，卸载时释放 */
const PeekLabel = ({ text }) => {
  const texture = useMemo(() => createLabelTexture(text), [text]);

  // 换了文字（新贴图）或卸载：释放旧贴图
  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <sprite position={[0, CARD_HEIGHT / 2 + 0.3, 0.05]} scale={[2.1, 0.42, 1]} renderOrder={10}>
      <spriteMaterial map={texture} transparent depthTest={false} toneMapped={false} />
    </sprite>
  );
};

/**
 * 一张会飞的牌。face：卡面贴图；placement：要去哪（见 transformOf）；carrierRef：拿着它的小人的位置（ref）；
 * sealed：蒙一层「已盖牌」；hoverable：能点——鼠标放上去时冒出来、放大一点、出现紫色描边、变手形；
 * peek：鼠标放上去时头上显示的小标签（对手的手牌用）；onClick：左键点这张牌（11-06 起右键点也一样）；
 * onHover(true / false)：鼠标移上来 / 移开（10-31，外面显示放大的说明框）
 */
export const CardActor = ({ face, placement, carrierRef, actorRef, sealed, hoverable, peek, onClick, onHover }) => {
  const ownGroup = useRef();
  const group = actorRef ?? ownGroup;
  const positioned = useRef(false); // 摆到过位置没有（10-31 从 placed 改名，免得和摆法 placed 弄混）
  const hop = useRef({ key: null, start: -Infinity }); // 甩牌动画（10-31）：现在这个落点的标记、开始跳的时间
  const [hovered, setHovered] = useState(false);
  const target = useMemo(() => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), scale: 1 }), []);
  const reacting = hovered && (hoverable || peek); // 鼠标放上去要不要有反应

  // 每一帧：算出目标（换了落点就加上跳起来的高度），朝它缓动过去；第一次直接放到位，不从原点飞过来
  useFrame((state, delta) => {
    const time = state.clock.elapsedTime;
    transformOf(placement, carrierRef?.current, state, reacting, target);

    // 换了落点（刚放进法阵、亮了牌被甩出去）：从这一刻起多跳一个抛物线，看起来是甩出去再落下；页面刚打开时的第一次摆放不跳
    const key = placement.kind === 'placed'
      ? `${placement.round}:${placement.slot}:${placement.tossed}`
      : null;

    if (key !== hop.current.key) {
      hop.current.key = key;
      hop.current.start = key && positioned.current ? time : -Infinity;
    }

    const progress = (time - hop.current.start) / TOSS_TIME;
    if (progress < 1) target.position.y += TOSS_HEIGHT * 4 * progress * (1 - progress);

    const scale = target.scale * (hoverable && hovered ? 1.06 : 1);
    const node = group.current;

    if (!positioned.current) {
      node.position.copy(target.position);
      node.quaternion.copy(target.quaternion);
      node.scale.setScalar(scale);
      positioned.current = true;
      return;
    }

    const k = 1 - Math.exp(-Math.min(delta, 0.05) * 10);
    node.position.lerp(target.position, k);
    node.quaternion.slerp(target.quaternion, k);
    node.scale.setScalar(node.scale.x + (scale - node.scale.x) * k);
  });

  /** 鼠标移上来：能点的牌变手形；告诉外面指着这张 */
  const onPointerOver = (event) => {
    event.stopPropagation();
    setHovered(true);
    if (hoverable) document.body.style.cursor = 'pointer';
    onHover?.(true);
  };

  /** 鼠标移开：恢复；告诉外面不指着了 */
  const onPointerOut = () => {
    setHovered(false);
    document.body.style.cursor = '';
    onHover?.(false);
  };

  /** 左键点：交给外面（不再往下传给地面）；只能看不能点的对手手牌，点一下开关小标签（手机上没有鼠标悬停） */
  const handleClick = (event) => {
    event.stopPropagation();

    if (onClick) onClick();
    else if (peek) setHovered((shown) => !shown);
  };

  /**
   * 右键点（11-06，用户：右键点手牌小人就去拿）：我的牌（手牌、法阵里的）和左键一样交给外面，不再往下传给地面；
   * 对手的牌没有 onClick，照旧传给地面（小人走过去）
   */
  const handleContextMenu = (event) => {
    if (!onClick) return;
    event.stopPropagation();
    onClick();
  };

  return (
    <group ref={group}>
      {/* 牌面、牌背 */}
      <mesh
        onClick={handleClick}
        onContextMenu={handleContextMenu}
        onPointerOver={onPointerOver}
        onPointerOut={onPointerOut}
      >
        <planeGeometry args={[CARD_WIDTH, CARD_HEIGHT]} />
        <meshBasicMaterial map={face} toneMapped={false} />
      </mesh>
      {/* 牌背也接鼠标：对手的手牌朝着他，我这边看到、指到的是牌背 */}
      <mesh
        rotation={[0, Math.PI, 0]}
        onClick={handleClick}
        onContextMenu={handleContextMenu}
        onPointerOver={onPointerOver}
        onPointerOut={onPointerOut}
      >
        <planeGeometry args={[CARD_WIDTH, CARD_HEIGHT]} />
        <meshBasicMaterial map={getCardBackTexture()} toneMapped={false} />
      </mesh>

      {/* 「已盖牌」蒙层 */}
      {sealed && (
        <mesh position={[0, 0, 0.004]}>
          <planeGeometry args={[CARD_WIDTH, CARD_HEIGHT]} />
          <meshBasicMaterial map={getSealTexture()} transparent depthWrite={false} toneMapped={false} />
        </mesh>
      )}

      {/* 鼠标放上来时的描边（11-11 起是场景的金色，原来是紫色） */}
      {hoverable && hovered && (
        <mesh position={[0, 0, -0.004]}>
          <planeGeometry args={[CARD_WIDTH + 0.08, CARD_HEIGHT + 0.08]} />
          <meshBasicMaterial color={cardColors().outline} toneMapped={false} />
        </mesh>
      )}

      {/* 对手手牌：鼠标放上来时头上出小标签 */}
      {peek && hovered && <PeekLabel text={peek} />}
    </group>
  );
};

/** 对手盖了牌时，法阵里对面那半出现的一叠扣着的牌（固定 3 张错开摆，看不出他出了几张），轻轻一闪一闪 */
export const CardBackStack = () => {
  const glow = useRef();

  // 一闪一闪
  useFrame((state) => {
    glow.current.opacity = 0.35 + Math.sin(state.clock.elapsedTime * 3) * 0.2;
  });

  return (
    <group position={[0, CIRCLE_CARD_Y, -CIRCLE_SLOT_Z]}>
      {[[-0.06, 0.12], [0.05, -0.08], [0, 0.02]].map(([x, turn], i) => (
        <mesh key={x} position={[x, i * 0.012, 0]} rotation={[-Math.PI / 2, 0, turn]} scale={PLACED_SCALE}>
          <planeGeometry args={[CARD_WIDTH, CARD_HEIGHT]} />
          <meshBasicMaterial map={getCardBackTexture()} toneMapped={false} />
        </mesh>
      ))}
      <mesh position={[0, -0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[CARD_WIDTH * 1.4, CARD_HEIGHT * 1.25]} />
        <meshBasicMaterial ref={glow} color={cardColors().glow} transparent depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
};

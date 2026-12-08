/**
 * BattleScene —— 3D 战场（前端美化第 3 步，10-30）：整页铺在对战页下面，HP、倒计时、出牌面板这些界面叠在它上面。
 *   - 场地和法阵、双方 8 张牌（arena.jsx、cards.jsx），双方的小人
 *   - 我的小人（参考云顶之弈的小小英雄）：右键点地面走过去；左键点牌，走过去拿起来顶在头上；
 *     拿着牌走进出牌区（或左键点出牌区，小人自己走过去）就放到桌上，这时才算选了这张牌（onDeliver）；
 *     左键点桌上自己的牌，走过去拿回来（onTakeBack）。小人只管「选牌」，分点数、盖牌还是玩家在面板上做
 *   - 桌上：我要出的牌（盖了牌蒙「已盖牌」）、对手盖了牌时一叠扣着的牌、对手亮出的牌
 *   - hits 换了：受伤的一方小人播受击动画，HP 变了的一方小人头上飘数字（11-01）；ending：对局结束，赢的跳、输的趴
 *   - 对手的小人按 remoteRef（同步来的位置，已经转到我这边的坐标）走；没有就站在对面
 * 10-30 第二版（用户）：出牌区换成战场正中的五芒星法阵（桌子在法阵中间），拿着牌走进法阵就放下；
 *   手牌排成扇形（我的牌面朝我，对手的朝他、我看到统一的牌背，鼠标放上去显示他剩下的点数）
 * 10-31（用户）：去掉法阵中间的桌子，出的牌直接平躺在法阵里（这个文件里说的「桌上」都是指法阵里摆牌的地方）；
 *   亮了牌甩出去（随机的落点和角度，见 cards.jsx 的 placedTransform），回放上一回合时我这半也甩着我亮过的牌；
 *   卡面加技能介绍（skillIntros）；鼠标指着的牌（没有就看小人拿着、要去拿的那张）告诉外面，显示放大的说明框（onInspect）
 * 10-31 第二次（用户：右边做一个已用完卡牌的废弃摆放区）：双方原生值用完的牌不再留在扇形手牌里，叠到法阵右边废弃区里自己那半
 * 10-31 第三次（用户：我的放战场右下方、对手的放右上方，鼠标移上去无规则展开）：两摞分开放；鼠标移到哪一摞（框、牌、
 *   展开后的那片）上，哪一摞就展开（spreadSide），全移开 0.25 秒后收起；电脑上镜头取景一定包进两摞（frameDiscard）
 * 10-31 第四次（用户：散开就能看到卡牌上的内容，不要另外的说明框）：展开的牌飞到镜头前、按屏幕像素放大（spreadSlots），
 *   指针指着的那张再凑近摆正；废弃区的牌不再弹放大说明框、对手那摞也不出小标签
 * 11-01（对战动画）：受伤的一方小人头上飘数字（FloatingNumber）；双方身上有效果时，小人身上带着对应的特效（statusEffects.jsx）
 * 11-05（用户：电脑上小人能走的地方只有手机屏幕那么大，要自适应、整个屏幕都能走）：能走的范围不再是写死的一小块，
 *   而是镜头摆好以后算出的「画面里看得见的那片地面」（walkRegionFor，去掉对战页界面挡住的地方 walkInsets），窗口一变就重算；
 *   对手的小人也按我这边的范围画（他的屏幕可能比我的大）
 * 11-09（UI 重构 3.1，docs/UI重构-进度.md）：战场跟着场景走（scene，见 scenes.js）：台面、云海、石柱、灯光、雾都交给
 *   场景的环境（environments/，先做了「灵契仙山」）；原来写死的紫色灯光、紫 / 粉的我方 / 对方颜色改从场景取
 * 这个文件里有 three.js，对战页里懒加载它。
 */
import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

import Arena from './arena';
import SceneEnvironment from './environments';
import SceneReady from './SceneReady';
import CardCastWorld from './cinematics/CardCastWorld';
import { getXianshanTextureLoadState } from './environments/xianshan/textureLoading';
import { sceneOf } from './scenes';
import { CardActor, CardBackStack, depthForHeight, pointAtDepth } from './cards';
import { createFaceTexture, createNumberTexture, setCardScene } from './cardTexture';
import { CardArtContext } from '../CardFace';
import { HealBurst, StatusEffects } from './statusEffects';
import {
  CIRCLE_SLOT_X, clampToWalkArea, CONTENT, CONTENT_COMPACT, deliverSpot, DISCARD, DISCARD_POINTS, fanLayout, inPlayZone,
  MAX_CIRCLE_CARDS, mirror, MY_HAND, MY_HAND_COMPACT, pickSpot, spreadSlots, START_SPOT, THEIR_HAND, WALK_LIMIT, WALK_SPEED,
} from './layout';
import Avatar from '../avatar/Avatar';
import { elementColor } from '../../chain/wuxing';

const SLOT_INDEXES = [0, 1, 2, 3, 4, 5, 6, 7];

/** 把角度 from 朝 to 转过去一部分（k 是比例 0 ~ 1），走最短的那一边 */
const turnToward = (from, to, k) => {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return from + diff * k;
};

/**
 * 一方 8 张牌的卡面贴图：牌的数据（剩下的原生值、技能次数）或技能介绍变了就重画；卸载时释放。
 * skillIntros：技能编号 → 介绍文字（10-31 加，卡面上每个技能下面写它）；
 * 11-02（五行玩法第 3 步）：再传属性名和颜色，卡面右上角画属性角标
 */
const useFaceTextures = (slots, catalog, accent, skillIntros) => {
  const cardArt = useContext(CardArtContext);
  const faces = useMemo(() => slots.map(() => createFaceTexture()), [slots.length]);
  const signature = JSON.stringify([slots, skillIntros]);

  // 卡组、卡种目录或场景换色后，按最新卡名取图并重画双方卡面。
  useEffect(() => {
    slots.forEach((slot, i) => {
      const cardType = catalog.cardTypes[slot.cardId];

      faces[i].update({
        battleUrl: cardArt?.[slot.cardId]?.battleUrl,
        metadataCID: cardType?.metadataCID,
        cardId: slot.cardId,
        name: cardType?.name ?? `卡种 #${slot.cardId}`,
        pointsLeft: slot.pointsLeft,
        nativePoints: cardType?.nativePoints ?? '?',
        element: catalog.elements[cardType?.elementId] ?? '',
        elementColor: elementColor(catalog.elements[cardType?.elementId]),
        skills: (cardType?.skills ?? []).map((skill, k) => ({
          name: catalog.skills[skill.skillId]?.name ?? `技能 #${skill.skillId}`,
          left: slot.usesLeft[k] ?? 0,
          total: skill.uses,
          manaCost: skill.manaCost,
          intro: skillIntros?.[skill.skillId] ?? '',
        })),
        accent,
      });
    });
  }, [faces, signature, catalog, accent, cardArt]);

  // 卸载（或者牌数变了）时释放旧贴图
  useEffect(() => () => faces.forEach((face) => face.dispose()), [faces]);

  return faces;
};

// 镜头的方向（从目标点往斜上方 45°）、目标点、内容的关键点（见 layout.js 的 CONTENT；竖屏用 CONTENT_COMPACT）
const CAMERA_DIR = new THREE.Vector3(0, Math.SQRT1_2, Math.SQRT1_2);
const CAMERA_TARGET = new THREE.Vector3(0, CONTENT.target.y, CONTENT.target.z);
/** 一串 [x, y, z] 换成 three.js 的向量 */
const toVectors = (points) => points.map(([x, y, z]) => new THREE.Vector3(x, y, z));

// 10-31 第三次：横屏都把废弃区两摞的外角也算进取景（几乎不用拉远）；竖屏只有电脑上算（手机竖屏用按钮看，不为它缩小场地）
const CONTENT_POINTS = {
  wide: toVectors([...CONTENT.points, ...DISCARD_POINTS]),
  compact: toVectors(CONTENT_COMPACT.points),
  compactWithDiscard: toVectors([...CONTENT_COMPACT.points, ...DISCARD_POINTS]),
};

const viewPoint = new THREE.Vector3();

/** 画面是不是竖屏（宽比高的 0.8 还小）：竖屏时扇形收紧、取景按收紧后的内容算 */
const isCompact = (size) => size.width < size.height * 0.8;

/**
 * 镜头离目标 distance 时，内容的关键点投影到画面上的范围（-1 ~ 1，不算 setViewOffset 的平移）：
 * 返回 { maxX 左右最远, minY 最下, maxY 最上 }。会把镜头临时摆到那个距离上；points 是要放进画面的关键点（CONTENT_POINTS 里的一组）
 */
const projectedExtent = (camera, distance, aspect, points) => {
  camera.position.copy(CAMERA_TARGET).addScaledVector(CAMERA_DIR, distance);
  camera.lookAt(CAMERA_TARGET);
  camera.updateMatrixWorld();
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  let maxX = 0;
  let minY = Infinity;
  let maxY = -Infinity;

  points.forEach((point) => {
    viewPoint.copy(point).applyMatrix4(camera.matrixWorldInverse);
    const depth = -viewPoint.z;
    maxX = Math.max(maxX, Math.abs(viewPoint.x / (depth * tan * aspect)));
    minY = Math.min(minY, viewPoint.y / (depth * tan));
    maxY = Math.max(maxY, viewPoint.y / (depth * tan));
  });

  return { maxX, minY, maxY };
};

// 小人能走的范围（11-05）：小人多高（比最高的那款高一点，算「头还在画面里」用）、身子多宽的一半（地面上的距离，
// 星狐横过来连尾巴大约这么宽；左右两边各往里收这么多，近处、远处在画面上留出的像素跟着小人一起变大变小）
const AVATAR_HEIGHT = 1.45;
const AVATAR_HALF_WIDTH = 0.65;
const walkRay = new THREE.Vector3();

/** 画面上 (u, v)（NDC，-1 ~ 1）那条视线落在高度 y 的水平面上的点 { x, z }；视线朝上、落不到就返回 null */
const hitPlane = (camera, u, v, y) => {
  walkRay.set(u, v, 0.5).unproject(camera).sub(camera.position);
  if (walkRay.y >= -1e-6) return null;

  const t = (y - camera.position.y) / walkRay.y;
  if (!Number.isFinite(t)) return null;
  return { x: camera.position.x + walkRay.x * t, z: camera.position.z + walkRay.z * t };
};

/**
 * 画面上 u（NDC）那条竖线落在地面上的斜线 { x0, slope }（线上的 x = x0 + slope × z）：
 * 取这条竖线上 vNear、vFar 两个高度的点，落到地面上连起来；落不到地面就返回 null
 */
const groundEdge = (camera, u, vNear, vFar) => {
  const a = hitPlane(camera, u, vNear, 0);
  const b = hitPlane(camera, u, vFar, 0);
  if (!a || !b || Math.abs(b.z - a.z) < 1e-6) return null;

  const slope = (b.x - a.x) / (b.z - a.z);
  return { x0: a.x - slope * a.z, slope };
};

/**
 * 小人能走的范围（11-05，用户：电脑上能走的地方只有手机屏幕那么大，要自适应、整个屏幕都能走）：画面里看得见的那片地面，
 * 去掉界面挡住的地方（walkInsets：上下左右各多少像素，对战页按屏幕宽窄算好）。要在镜头摆好、平移好（setViewOffset）以后算：
 *   近的一边 near：脚踩在画面下沿往上 bottom 像素的那条横线上（画面上的横线落在地面上，前后位置是一样的）；
 *   远的一边 far：头（AVATAR_HEIGHT 高）顶到画面上沿往下 top 像素的那条横线（再往远走头就出画面了）；落不到就走到 -WALK_LIMIT；
 *   左右两边：画面左右各往里 left / right 像素的两条竖线，落在地面上是两条斜线（远处宽、近处窄），再各往里收身子的半宽。
 * 返回 { near, far, left, right }（layout.js 的 clampToWalkArea 用）；画面太小、算不出来时返回 null（还用原来那块长方形）
 */
const walkRegionFor = (camera, size, walkInsets) => {
  if (!size.width || !size.height) return null;

  const { top = 0, bottom = 0, left = 0, right = 0 } = walkInsets ?? {};
  const vTop = 1 - (2 * top) / size.height;
  const vBottom = -1 + (2 * bottom) / size.height;
  const uLeft = -1 + (2 * left) / size.width;
  const uRight = 1 - (2 * right) / size.width;
  if (vTop <= vBottom || uRight <= uLeft) return null;

  // 前后：近的一边看脚，远的一边看头
  const nearHit = hitPlane(camera, 0, vBottom, 0);
  if (!nearHit) return null;
  const farHit = hitPlane(camera, 0, vTop, AVATAR_HEIGHT);
  const near = Math.min(nearHit.z, WALK_LIMIT);
  const far = farHit ? Math.max(farHit.z, -WALK_LIMIT) : -WALK_LIMIT;
  if (far >= near) return null;

  // 左右：取画面下方的两个高度（都落得到地面），连成地面上的两条斜线
  const vSecond = vBottom + Math.min(0.2, (vTop - vBottom) / 2);
  const leftEdge = groundEdge(camera, uLeft, vBottom, vSecond);
  const rightEdge = groundEdge(camera, uRight, vBottom, vSecond);
  if (!leftEdge || !rightEdge) return null;

  // 小人身子有宽度：两条边各往里收 AVATAR_HALF_WIDTH，走到边上整个身子还在画面里、不钻到面板底下
  return {
    near,
    far,
    left: { x0: leftEdge.x0 + AVATAR_HALF_WIDTH, slope: leftEdge.slope },
    right: { x0: rightEdge.x0 - AVATAR_HALF_WIDTH, slope: rightEdge.slope },
  };
};

/**
 * 镜头：从我身后斜上方（45°）看着战场正中（法阵中心），左右永远居中（10-30 第三版，用户：战斗没在地图上居中）。
 * 自适应：不按整个圆台，只按「双方手牌 + 法阵 + 桌子」的关键点取景——
 *   窗口大小或界面挡住的地方变了，就二分找出「关键点投影后都在没挡住的那块里」的最近距离（越近东西越大），
 *   再把内容的上下中点平移到上下信息栏中间（insets.top / bottom，像素）；宽屏右边有面板时左右各留 insets.side 像素（两边一样多，还是居中）
 * frameDiscard（10-31 第三次）：竖屏时也把废弃区两摞包进取景（电脑上；手机竖屏用按钮看，不为它缩小场地）
 * walkInsets、regionRef（11-05）：镜头摆好以后，按 walkInsets 算出小人能走的范围（walkRegionFor），放进 regionRef.current
 */
const BattleCamera = ({ insets, frameDiscard, walkInsets, regionRef }) => {
  const { camera, size } = useThree();
  const fitted = useRef({ key: '', distance: 12, shift: 0 });

  // 每一帧摆镜头；窗口大小、手机转屏、界面变了才重新算距离和平移，摆好以后再重算一次小人能走的范围（11-05）
  useFrame(() => {
    const { top = 0, bottom = 0, side = 0 } = insets ?? {};
    const walkKey = walkInsets ? `${walkInsets.top},${walkInsets.bottom},${walkInsets.left},${walkInsets.right}` : '';
    const key = `${size.width}x${size.height}:${top},${bottom},${side}:${frameDiscard ? 1 : 0}:${walkKey}`;
    const fit = fitted.current;
    const refit = fit.key !== key;

    if (refit) {
      const aspect = size.width / size.height;
      const allowX = Math.max(1 - (2 * side) / size.width, 0.2);
      const allowY = Math.max(1 - (top + bottom) / size.height, 0.2);

      // 横屏：手牌、法阵、废弃区；竖屏：收紧的手牌、法阵，电脑上再加废弃区
      let points = CONTENT_POINTS.wide;
      if (isCompact(size)) points = frameDiscard ? CONTENT_POINTS.compactWithDiscard : CONTENT_POINTS.compact;

      let near = 3;
      let far = 80;

      for (let i = 0; i < 26; i += 1) {
        const middle = (near + far) / 2;
        const { maxX, minY, maxY } = projectedExtent(camera, middle, aspect, points);

        if (maxX <= allowX && (maxY - minY) / 2 <= allowY) far = middle;
        else near = middle;
      }

      const { minY, maxY } = projectedExtent(camera, far, aspect, points);
      fit.key = key;
      fit.distance = far;
      fit.shift = (((bottom - top) / size.height - (maxY + minY) / 2) * size.height) / 2;
    }

    camera.position.copy(CAMERA_TARGET).addScaledVector(CAMERA_DIR, fit.distance);
    camera.lookAt(CAMERA_TARGET);
    camera.setViewOffset(size.width, size.height, 0, fit.shift, size.width, size.height);

    // 小人能走的范围跟着镜头变（11-05）：要用摆好、平移好的镜头算
    if (refit && regionRef) {
      camera.updateMatrixWorld();
      regionRef.current = walkRegionFor(camera, size, walkInsets);
    }
  });

  return null;
};

/**
 * 对手的小人：remoteRef.current 是同步来的位置 { x, z, facing }（已经转到我这边的坐标），按走路的速度跟过去，
 * 不瞬移（离得太远，比如刚连上时，直接跳过去）；没有同步数据就站在对面开局的位置，脸朝着我。
 * action 传了就播它（受击、胜负），没传就按走没走播走路 / 待机。
 * children 挂在小人的 group 里、跟着小人走（11-01：头上飘的数字）
 * regionRef（11-05）：我这边小人能走的范围。对手的屏幕可能比我的大，他走到的地方可能在我的画面外面，
 *   所以先按我这边的范围拉回来再画（只影响我这边的画面）
 */
const TheirAvatar = ({ group, kind, chibi, remoteRef, regionRef, action, actionKey, onActionEnd, children }) => {
  const self = useRef({ ...mirror(START_SPOT), facing: 0, goal: 0, moving: false });
  const [moving, setMoving] = useState(false);

  // 每一帧：朝同步来的位置走 → 转身 → 摆到位置上
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const state = self.current;
    const remote = remoteRef?.current;
    let walking = false;

    if (remote) {
      // 对手走到的地方按我这边能走的范围拉回来（11-05；镜头还没算出范围时照原样）
      const spot = regionRef?.current ? clampToWalkArea(remote, regionRef.current) : remote;
      const dx = spot.x - state.x;
      const dz = spot.z - state.z;
      const dist = Math.hypot(dx, dz);
      const step = WALK_SPEED * 1.15 * dt;

      if (dist > 4) {
        state.x = spot.x;
        state.z = spot.z;
      } else if (dist > step) {
        state.x += (dx / dist) * step;
        state.z += (dz / dist) * step;
        state.goal = Math.atan2(dx, dz);
        walking = true;
      } else {
        state.x = spot.x;
        state.z = spot.z;
        state.goal = remote.facing;
      }
    }

    state.facing = turnToward(state.facing, state.goal, 1 - Math.exp(-dt * 12));
    group.current.position.set(state.x, 0, state.z);
    group.current.rotation.y = state.facing;

    if (walking !== state.moving) {
      state.moving = walking;
      setMoving(walking);
    }
  }, chibi ? -2 : 0); // 仙山伙伴随后按本帧真实朝向选取正、侧或背面。

  return (
    <group ref={group}>
      <Avatar
        kind={kind}
        chibi={chibi}
        boardView
        action={action ?? (moving ? 'walk' : 'idle')}
        actionKey={actionKey}
        onActionEnd={onActionEnd}
      />
      {children}
    </group>
  );
};

// 小人头上飘的数字（11-01）：从多高开始飘、飘多高、飘多久（秒）、多大（宽、高）
const NUMBER = { start: 1.75, rise: 0.9, time: 1.4, width: 1.8, height: 0.9 };

/**
 * 小人头上往上飘的大数字（11-01，用户：伤害数字也飘在小人头上）：挂在小人的 group 里跟着小人走，sprite 总是面朝镜头。
 * delta 是 HP 变了多少（掉血红、回血绿）；先放大冒出来、再往上飘、后半段淡掉，飘完调一次 onDone
 */
const FloatingNumber = ({ delta, onDone }) => {
  const sprite = useRef();
  const born = useRef(null);
  const finished = useRef(false);
  const texture = useMemo(() => createNumberTexture(delta), [delta]);

  // 换了贴图或卸载：释放
  useEffect(() => () => texture.dispose(), [texture]);

  // 每一帧：按过了多久摆高度、大小、透明度；飘完调 onDone（只调一次）
  useFrame((state) => {
    if (born.current === null) born.current = state.clock.elapsedTime;
    const t = Math.min(1, (state.clock.elapsedTime - born.current) / NUMBER.time);
    const pop = t < 0.15 ? 0.5 + (t / 0.15) * 0.7 : 1.2 - Math.min(0.2, (t - 0.15) * 0.6);

    sprite.current.position.y = NUMBER.start + t * NUMBER.rise;
    sprite.current.scale.set(NUMBER.width * pop, NUMBER.height * pop, 1);
    sprite.current.material.opacity = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;

    if (t >= 1 && !finished.current) {
      finished.current = true;
      onDone();
    }
  });

  return (
    <>
      <sprite ref={sprite} position={[0, NUMBER.start, 0]} scale={[0.01, 0.01, 1]} renderOrder={20}>
        <spriteMaterial map={texture} transparent depthTest={false} toneMapped={false} />
      </sprite>
      {/* 回血时小人身上再冒一阵绿色光点（11-01 技能特效） */}
      {delta > 0 && <HealBurst />}
    </>
  );
};

const catcherCorner = new THREE.Vector3();
const catcherOpposite = new THREE.Vector3();
const catcherRight = new THREE.Vector3();
const catcherUp = new THREE.Vector3();
const pileProbe = new THREE.Vector3();

/**
 * 废弃区展开时那一片的范围（10-31 第三次加，第四次改成跟着镜头）：一块看不见的板，面朝镜头、在展开的牌后面，
 * 盖住展开的那片和那摞；只接指针——停在牌和牌的空隙里、从那摞移到展开的牌上，都算还指着废弃区，不会收起来。
 * box：那一片在屏幕上的范围（NDC）；heightPx：牌在屏幕上多高（板放在比牌远一点的地方）；onHover(true / false)
 */
const SpreadCatcher = ({ box, heightPx, onHover }) => {
  const mesh = useRef();

  // 每一帧按镜头摆：两个对角对准那片的范围，算出宽、高
  useFrame(({ camera, size }) => {
    const depth = depthForHeight(heightPx, camera, size) + 0.3;
    pointAtDepth(box.left, box.bottom, depth, camera, catcherCorner);
    pointAtDepth(box.right, box.top, depth, camera, catcherOpposite);
    pointAtDepth((box.left + box.right) / 2, (box.bottom + box.top) / 2, depth, camera, mesh.current.position);

    catcherRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    catcherUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    catcherOpposite.sub(catcherCorner);
    mesh.current.quaternion.copy(camera.quaternion);
    mesh.current.scale.set(Math.abs(catcherOpposite.dot(catcherRight)), Math.abs(catcherOpposite.dot(catcherUp)), 1);
  });

  return (
    <mesh ref={mesh} onPointerOver={() => onHover(true)} onPointerOut={() => onHover(false)}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial transparent opacity={0} depthWrite={false} />
    </mesh>
  );
};

/**
 * 画布里的整个战场（参数见文件开头和 BattleScene）。
 * scene：这局用的场景（scenes.js 的场景对象，11-09）；没给就用默认的仙山
 */
const Battlefield = ({
  scene = sceneOf(),
  mySlots, theirSlots, catalog, skillIntros, myKind, theirKind,
  myTable, myRound, mySealed, myTossed, myReplay, theirTable, theirRound, theirSealed,
  canPick, blockedReason, onDeliver, onTakeBack, onHint, onInspect,
  hits, ending, insets, frameDiscard, walkInsets, remoteRef, onMyState,
  myEffects, theirEffects, round, cast,
}) => {
  // 卡牌的贴图按这局的场景画（11-11，UI 重构 3.3）：要在画卡面、牌背之前告诉 cardTexture
  setCardScene(scene);
  const myFaces = useFaceTextures(mySlots, catalog, scene.colors.me, skillIntros);
  const theirFaces = useFaceTextures(theirSlots, catalog, scene.colors.them, skillIntros);
  const { size, camera } = useThree();
  const myHand = isCompact(size) ? MY_HAND_COMPACT : MY_HAND; // 竖屏时我的扇形收紧
  const avatar = useRef();
  const enemyAvatar = useRef();
  // 同卡种可以重复上场。每一方的八个手牌槽分别保存实际移动中的 3D 牌体。
  const cardActors = useMemo(() => ({
    me: SLOT_INDEXES.map(() => React.createRef()),
    them: SLOT_INDEXES.map(() => React.createRef()),
  }), []);

  // 我的小人：位置、朝向（facing 现在的，goal 要转到的）、要去的点、到了要做的事、出牌区「进来就放牌」开没开、在不在走、
  // 上一次按哪个范围拉回来过（region，11-05：范围变了才重新拉一次）
  const me = useRef({
    ...START_SPOT,
    facing: 0,
    goal: 0,
    target: null,
    task: null,
    armed: true,
    moving: false,
    region: null,
  });

  // 小人能走的范围（11-05）：镜头（BattleCamera）摆好以后算出来放在这里；还没算出来是 null（先用 layout.js 的长方形）
  const walkRegion = useRef(null);
  const carryingRef = useRef(null); // 手上拿着第几张牌（每一帧的判断要用最新的，所以 ref 和 state 各存一份）
  const [carrying, setCarrying] = useState(null);
  const [selected, setSelected] = useState(null); // 小人正要去拿的那张：在扇形里抬高，两边的牌让开（10-30 第三版）
  const [moving, setMoving] = useState(false);
  const [myShot, setMyShot] = useState(null); // 我的小人正在播的一次性动作 { name, key }
  const [theirShot, setTheirShot] = useState(null);
  const [hoveredCard, setHoveredCard] = useState(null); // 鼠标指着的牌 { side, index }（放大说明框用，10-31）
  const [replayDismissed, setReplayDismissed] = useState(null); // 哪一回合的回放，我这半已经收回手里了（10-31）
  const [spreadSide, setSpreadSide] = useState(null); // 哪一方的废弃区正展开着：'me' / 'them' / null（10-31 第三次）
  const [numbers, setNumbers] = useState([]); // 小人头上正在飘的数字 [{ key, side, delta }]（11-01）
  const discardHovers = useRef({ me: new Set(), them: new Set() }); // 每一方废弃区上鼠标正指着的东西（框、牌、展开的那片）
  const collapseTimer = useRef(null);

  // 回放上一回合时我这半甩着的牌（10-31）：这回合还没往法阵里放牌、也还没去拿牌时才摆着，一去拿牌就收回手里
  const myReplayShown = myReplay && myTable.length === 0 && replayDismissed !== myReplay.round
    ? myReplay.slots
    : [];

  // 废弃区里的牌（10-31 第二次）：原生值用完、又没摆在法阵里（这回合放下的、回放里甩着的）的牌，按序号排
  const myDiscard = SLOT_INDEXES.filter(
    (i) => mySlots[i].pointsLeft === 0 && !myTable.includes(i) && !myReplayShown.includes(i),
  );

  const theirDiscard = SLOT_INDEXES.filter((i) => theirSlots[i].pointsLeft === 0 && !theirTable.includes(i));

  /** 换手上拿的牌（null = 空手） */
  const setCarried = (index) => {
    carryingRef.current = index;
    setCarrying(index);
  };

  /** 我的小人播一个一次性动作：拿牌、放牌时弯一下腰 */
  const playPick = () => setMyShot({ name: 'pick', key: performance.now() });

  /**
   * 让小人走到 spot（限制在能走的范围里：11-05 起是镜头算出来的整片看得见的地面），到了以后做 task（没有就只是走过去）；
   * 去拿牌时那张牌标成选中，别的任务取消选中
   */
  const walkTo = (spot, task = null) => {
    me.current.target = clampToWalkArea(spot, walkRegion.current);
    me.current.task = task;
    setSelected(task?.kind === 'pick' ? task.index : null);
  };

  /** 现在能不能拿牌：不能就提示原因，返回 false */
  const allowed = () => {
    if (canPick) return true;
    onHint(blockedReason || '现在不能出牌');
    return false;
  };

  /** 把手上的牌放到桌上：交给外面加进要出的牌（外面不收，比如桌上满了，就还拿在手上） */
  const deliver = () => {
    const index = carryingRef.current;
    if (index === null || !onDeliver(index)) return;
    setCarried(null);
    me.current.target = null;
    me.current.task = null;
    me.current.goal = Math.PI;
    playPick();
  };

  /** 走到了：按任务拿牌、把牌放回手里、从桌上拿回、放牌（路上盖了牌或盖牌期过了就什么都不做） */
  const arrive = (task) => {
    if (!task) return;
    setSelected(null);

    if (task.kind === 'deliver') {
      deliver();
      return;
    }

    if (!canPick) return;

    const { index } = task;

    if (task.kind === 'pick' && !myTable.includes(index) && mySlots[index].pointsLeft > 0) {
      setCarried(index);
      me.current.goal = 0;
      playPick();
    } else if (task.kind === 'putback') {
      setCarried(null);
      me.current.goal = 0;
      playPick();
    } else if (task.kind === 'take' && myTable.includes(index)) {
      onTakeBack(index);
      setCarried(index);
      me.current.armed = false;
      me.current.goal = Math.PI;
      playPick();
    }
  };

  /** 右键点地面：小人走过去（拿着牌也照样走，走进出牌区就放下） */
  const onGroundContextMenu = (event) => {
    event.stopPropagation();
    walkTo({ x: event.point.x, z: event.point.z });
  };

  /** 左键点地面：拿着牌时点在法阵里 = 去放牌；手机、平板上没有右键，手指点地面 = 小人走过去；电脑上点别的地方不管 */
  const onGroundClick = (event) => {
    if (carryingRef.current !== null && inPlayZone(event.point)) {
      walkTo(deliverSpot(event.point.x), { kind: 'deliver' });
    } else if (event.nativeEvent?.pointerType === 'touch') {
      walkTo({ x: event.point.x, z: event.point.z });
    }
  };

  /** 左键点法阵：拿着牌就走过去放下；空手时提示怎么操作 */
  const onDeliverClick = (event) => {
    event.stopPropagation();

    if (carryingRef.current === null) {
      onHint('先点一张手牌（左键、右键都行），小人拿起来以后，再走进中间的法阵（或左键点法阵）放下');
      return;
    }

    walkTo(deliverSpot(event.point.x), { kind: 'deliver' });
  };

  /** 左键点我的第 index 张牌（在手牌里或者在头顶）：走过去拿起来；手上拿的就是它 → 放回去；拿着别的 → 那张先飞回去 */
  const onStandCardClick = (index) => {
    if (!allowed()) return;

    if (mySlots[index].pointsLeft === 0) {
      onHint('这张牌的原生值用完了，本场不能再出');
      return;
    }

    // 牌放回手里 / 被选中后在扇形里的角度：按「除了桌上的、废弃区里的都在手里」排（手上拿着的那张也会回到扇形里；
    // 10-31 第二次加：原生值用完的在废弃区，不占扇形的位置）
    const handAfter = SLOT_INDEXES.filter((k) => !myTable.includes(k) && mySlots[k].pointsLeft > 0);

    if (carryingRef.current === index) {
      walkTo(pickSpot(fanLayout(handAfter, null, myHand).get(index).angle), { kind: 'putback', index });
      return;
    }

    if (carryingRef.current === null && myTable.length >= MAX_CIRCLE_CARDS) {
      onHint('法阵里已经 3 张了，每回合最多出 3 张');
      return;
    }

    // 开始拿这一回合的牌：回放里还甩着的牌先收回手里（10-31）
    if (myReplay) setReplayDismissed(myReplay.round);
    setCarried(null);
    walkTo(pickSpot(fanLayout(handAfter, index, myHand).get(index).angle), { kind: 'pick', index });
  };

  /** 左键点桌上我的第 index 张牌：走到它前面拿回来（这张不出了）；手上拿着别的就先让那张飞回去 */
  const onTableCardClick = (index) => {
    if (!allowed()) return;
    setCarried(null);
    walkTo(deliverSpot(CIRCLE_SLOT_X[myTable.indexOf(index)]), { kind: 'take', index });
  };

  /** 鼠标移到 / 移开 side 那一方的第 index 张牌：记下指着哪张（移开时只清自己，免得从一张移到另一张时把新指着的清掉） */
  const hoverCard = (side, index, over) => setHoveredCard((current) => {
    if (over) return { side, index };
    return current?.side === side && current.index === index ? null : current;
  });

  /**
   * 鼠标移到 / 移开 side 那一方废弃区上的一样东西（10-31 第三次；key：'frame' 框、'area' 展开的那片、'card-序号' 牌）：
   * 有任何一样指着就马上展开；全都移开了，等 0.25 秒还没移回来才收起（在框、牌、空隙之间移动时不闪）
   */
  const hoverDiscard = (side, key, over) => {
    const sources = discardHovers.current[side];

    if (over) sources.add(key);
    else sources.delete(key);

    clearTimeout(collapseTimer.current);

    if (sources.size > 0) {
      setSpreadSide(side);
      return;
    }

    collapseTimer.current = setTimeout(() => {
      setSpreadSide((current) => (current === side ? null : current));
    }, 250);
  };

  /**
   * 鼠标移到 / 移开 side 那一方的第 index 张牌（10-31 第三次）：放大说明框跟着它；这张在废弃区里，就也算指着那一方的废弃区。
   * 移开时只要记过就删（牌可能已经飞出废弃区了）
   */
  const onCardHover = (side, index, over) => {
    hoverCard(side, index, over);
    const key = `card-${index}`;
    const inDiscard = (side === 'them' ? theirDiscard : myDiscard).includes(index);
    if (over && inDiscard) hoverDiscard(side, key, true);
    if (!over && discardHovers.current[side].has(key)) hoverDiscard(side, key, false);
  };

  // 不能出牌了（盖了牌、盖牌期过了、在回放结算）：手上的牌飞回去，拿牌的路不走了（只是走路的照走）
  useEffect(() => {
    if (canPick) return;
    if (carryingRef.current !== null) setCarried(null);
    if (me.current.task) me.current.task = null;
    setSelected(null);
  }, [canPick]);

  // 结算出来有人受伤：受伤的那边播受击动画；HP 变了的那边小人头上飘数字（11-01）
  useEffect(() => {
    if (!hits) return;
    if (hits.me) setMyShot({ name: 'hit', key: hits.key });
    if (hits.them) setTheirShot({ name: 'hit', key: hits.key });

    const added = [['me', hits.meDelta], ['them', hits.themDelta]]
      .filter(([, delta]) => delta)
      .map(([side, delta]) => ({ key: `${hits.key}-${side}`, side, delta }));

    if (added.length) setNumbers((list) => [...list, ...added]);
  }, [hits?.key]);

  /** 小人头上的一个数字飘完了：从列表里删掉（11-01） */
  const removeNumber = (key) => setNumbers((list) => list.filter((item) => item.key !== key));

  /** 一方身上这一回合生效的效果种类（11-01，小人身上的特效）：这一回合在效果的起止回合里，去掉重复的 */
  const activeKinds = (effects = []) => [
    ...new Set(
      effects
        .filter((effect) => effect.firstRound <= round && round <= effect.lastRound)
        .map((effect) => effect.kind),
    ),
  ];

  /** 一方小人头上现在要飘的数字（11-01） */
  const numbersOf = (side) => numbers
    .filter((item) => item.side === side)
    .map((item) => <FloatingNumber key={item.key} delta={item.delta} onDone={() => removeNumber(item.key)} />);

  // 放大说明框显示哪张牌（10-31）：鼠标指着的；没有就看小人拿着的、要去拿的那张（手机上没有鼠标悬停）。
  // 10-31 第四次：指着的是废弃区里的牌就不显示（展开的牌本身就看得清）
  const hoveredDiscard = hoveredCard
    && (hoveredCard.side === 'them' ? theirDiscard : myDiscard).includes(hoveredCard.index);

  let inspected = hoveredDiscard ? null : hoveredCard;
  if (!inspected && carrying !== null) inspected = { side: 'me', index: carrying };
  if (!inspected && selected !== null) inspected = { side: 'me', index: selected };
  const inspectKey = inspected ? `${inspected.side}:${inspected.index}` : '';

  // 要显示的牌换了：告诉外面
  useEffect(() => {
    onInspect?.(inspected);
  }, [inspectKey]);

  // 卸载时清掉废弃区收起的定时器（10-31 第三次）
  useEffect(() => () => clearTimeout(collapseTimer.current), []);

  // 每一帧：小人朝目标走 → 转身 → 摆到位置上 → 拿着牌走进出牌区就放下 → 把位置交给同步（盖牌期外面会挡住不发）
  useFrame((_, delta) => {
    const self = me.current;
    const dt = Math.min(delta, 0.05);
    let walking = false;

    // 能走的范围变了（窗口变大变小、手机转屏）：要去的点、小人自己在新范围外面的，拉回范围里（11-05）
    const region = walkRegion.current;

    if (region && region !== self.region) {
      self.region = region;
      if (self.target) self.target = clampToWalkArea(self.target, region);
      Object.assign(self, clampToWalkArea(self, region));
    }

    if (self.target) {
      const dx = self.target.x - self.x;
      const dz = self.target.z - self.z;
      const dist = Math.hypot(dx, dz);
      const step = WALK_SPEED * dt;

      if (dist <= step) {
        const { task } = self;
        self.x = self.target.x;
        self.z = self.target.z;
        self.target = null;
        self.task = null;
        arrive(task);
      } else {
        self.x += (dx / dist) * step;
        self.z += (dz / dist) * step;
        self.goal = Math.atan2(dx, dz);
        walking = true;
      }
    }

    self.facing = turnToward(self.facing, self.goal, 1 - Math.exp(-dt * 12));
    avatar.current.position.set(self.x, 0, self.z);
    avatar.current.rotation.y = self.facing;

    // 走进法阵（出牌区）：拿着牌就放下（刚从桌上拿回牌时 armed 是 false，要先走出去再进来才会放）
    const inside = inPlayZone(self);

    if (!inside) {
      self.armed = true;
    } else if (self.armed && carryingRef.current !== null) {
      self.armed = false;
      deliver();
      walking = Boolean(self.target);
    }

    if (walking !== self.moving) {
      self.moving = walking;
      setMoving(walking);
    }

    onMyState?.(self);
  }, scene.id === 'xianshan' ? -2 : 0);

  // 双方扇形手牌现在的排法：桌上的、小人拿着的、回放里甩着的、废弃区里的不占位置；我要去拿的那张抬高、两边让开
  const myFan = fanLayout(
    SLOT_INDEXES.filter(
      (i) => !myTable.includes(i) && i !== carrying && !myReplayShown.includes(i) && !myDiscard.includes(i),
    ),
    selected,
    myHand,
  );

  const theirFan = fanLayout(
    SLOT_INDEXES.filter((i) => !theirTable.includes(i) && !theirDiscard.includes(i)),
    null,
    THEIR_HAND,
  );

  // 废弃区展开时每张牌在屏幕上的位置（10-31 第四次）：那摞的中心投到屏幕上，再按画面大小、界面挡住的地方摊开
  let spread = null;

  if (spreadSide) {
    pileProbe.set(DISCARD.x, 0, spreadSide === 'me' ? DISCARD.z : -DISCARD.z).project(camera);

    spread = spreadSlots(
      spreadSide,
      spreadSide === 'me' ? myDiscard : theirDiscard,
      { width: size.width, height: size.height, insets },
      { x: pileProbe.x, y: pileProbe.y },
    );
  }

  /** 废弃区展开时第 rank 张牌的摆法（屏幕位置、多高、歪多少、指针是不是正指着它）；没展开是 null（10-31 第四次） */
  const spreadOf = (side, index, rank) => {
    if (!spread || spreadSide !== side) return null;
    const front = hoveredCard?.side === side && hoveredCard.index === index;
    return { ...spread.cards[rank], heightPx: spread.heightPx, front };
  };

  /**
   * 我的第 index 张牌现在该在哪：这回合放进法阵的 → 第几个落牌位置（亮了牌就甩出去）；小人拿着 → 小人头顶；
   * 回放里我上一回合亮的 → 甩在法阵里（10-31）；原生值用完的 → 废弃区（10-31 第二次）；否则在扇形手牌里
   */
  const myPlacement = (index) => {
    const slot = myTable.indexOf(index);
    if (slot >= 0) return { kind: 'placed', side: 'me', slot, round: myRound, tossed: myTossed };
    if (carrying === index) return { kind: 'carried' };

    const shown = myReplayShown.indexOf(index);
    if (shown >= 0) return { kind: 'placed', side: 'me', slot: shown, round: myReplay.round, tossed: true };

    const rank = myDiscard.indexOf(index);

    if (rank >= 0) {
      return { kind: 'discard', side: 'me', index, rank, count: myDiscard.length, spread: spreadOf('me', index, rank) };
    }

    return { kind: 'hand', side: 'me', ...myFan.get(index) };
  };

  /**
   * 对手的第 index 张牌现在该在哪：亮出来了 → 甩在法阵里对面那半（10-31）；原生值用完的 → 废弃区（10-31 第二次）；
   * 否则在他的扇形手牌里
   */
  const theirPlacement = (index) => {
    const slot = theirTable.indexOf(index);
    if (slot >= 0) return { kind: 'placed', side: 'them', slot, round: theirRound, tossed: true };

    const rank = theirDiscard.indexOf(index);

    if (rank >= 0) {
      return {
        kind: 'discard',
        side: 'them',
        index,
        rank,
        count: theirDiscard.length,
        spread: spreadOf('them', index, rank),
      };
    }

    return { kind: 'hand', side: 'them', ...theirFan.get(index) };
  };

  /** 对手第 index 张手牌头上的小标签：卡名、剩下的原生值、技能剩余次数（链上本来公开） */
  const theirPeek = (index) => {
    const slot = theirSlots[index];
    const cardType = catalog.cardTypes[slot.cardId];

    const skills = (cardType?.skills ?? []).map(
      (skill, k) => `${catalog.skills[skill.skillId]?.name ?? '技能'} ${slot.usesLeft[k] ?? 0}/${skill.uses}`,
    );

    return [
      cardType?.name ?? `卡种 #${slot.cardId}`,
      `原生值 ${slot.pointsLeft}/${cardType?.nativePoints ?? '?'}`,
      ...skills,
    ].join(' · ');
  };

  // 双方小人现在播什么：结束了播胜负；有一次性动作播它；否则我的按走没走播走路 / 待机
  const myAction = ending ?? myShot?.name ?? (moving ? 'walk' : 'idle');
  const theirAction = ending ? (ending === 'win' ? 'lose' : 'win') : theirShot?.name;

  return (
    <>
      <BattleCamera
        insets={insets}
        frameDiscard={frameDiscard}
        walkInsets={walkInsets}
        regionRef={walkRegion}
      />

      {/* 场景的环境（11-09）：雾、灯光、环境反射、台面、云海、石柱这些都由场景自己画 */}
      <SceneEnvironment scene={scene} />

      <Arena
        scene={scene}
        circleActive={carrying !== null}
        onGroundContextMenu={onGroundContextMenu}
        onGroundClick={onGroundClick}
        onCircleClick={onDeliverClick}
        onDiscardHover={(side, over) => hoverDiscard(side, 'frame', over)}
      />

      {/* 废弃区展开时整片的范围：指针停在牌和牌的空隙里也不收起（10-31 第三次，第四次改成跟着镜头） */}
      {spread && (
        <SpreadCatcher
          box={spread.box}
          heightPx={spread.heightPx}
          onHover={(over) => hoverDiscard(spreadSide, 'area', over)}
        />
      )}

      {/* 我的 8 张牌：能拿的牌鼠标放上去会从扇形里冒出来、描边；指着哪张告诉外面（放大说明框） */}
      {SLOT_INDEXES.map((i) => {
        const onTable = myTable.includes(i);

        return (
          <CardActor
            key={`me-${i}`}
            actorRef={cardActors.me[i]}
            face={myFaces[i].texture}
            placement={myPlacement(i)}
            carrierRef={me}
            sealed={mySealed && onTable}
            hoverable={canPick && mySlots[i].pointsLeft > 0}
            onClick={() => (onTable ? onTableCardClick(i) : onStandCardClick(i))}
            onHover={(over) => onCardHover('me', i, over)}
          />
        );
      })}

      {/* 对手的 8 张牌（在手里时我看到牌背，鼠标放上去显示剩下的点数）、他盖了牌时桌上那叠扣着的牌 */}
      {SLOT_INDEXES.map((i) => (
        <CardActor
          key={`them-${i}`}
          actorRef={cardActors.them[i]}
          face={theirFaces[i].texture}
          placement={theirPlacement(i)}
          peek={theirTable.includes(i) || theirDiscard.includes(i) ? undefined : theirPeek(i)}
          onHover={(over) => onCardHover('them', i, over)}
        />
      ))}
      {theirSealed && <CardBackStack />}

      {/* 双方的小人（身上挂着效果特效、头上挂着飘的数字，11-01） */}
      <group ref={avatar}>
        <Avatar
          kind={myKind}
          chibi={scene.id === 'xianshan'}
          boardView
          action={myAction}
          actionKey={myShot?.key ?? 0}
          onActionEnd={() => setMyShot(null)}
        />
        <StatusEffects kinds={activeKinds(myEffects)} />
        {numbersOf('me')}
      </group>
      <TheirAvatar
        group={enemyAvatar}
        kind={theirKind}
        chibi={scene.id === 'xianshan'}
        remoteRef={remoteRef}
        regionRef={walkRegion}
        action={theirAction}
        actionKey={theirShot?.key ?? 0}
        onActionEnd={() => setTheirShot(null)}
      >
        <StatusEffects kinds={activeKinds(theirEffects)} />
        {numbersOf('them')}
      </TheirAvatar>
      {cast && scene.id === 'xianshan' && (
        <CardCastWorld
          cast={cast}
          cards={cardActors}
          avatars={{ me: avatar, them: enemyAvatar }}
          face={(cast.shot.side === 'me' ? myFaces : theirFaces)[cast.shot.slot]?.texture}
        />
      )}
    </>
  );
};

/**
 * 3D 战场画布（背景透明，露出对战页的战场图片）。参数：
 *   mySlots / theirSlots：双方 8 张牌的状态；catalog：卡种和技能；skillIntros：技能编号 → 介绍文字（卡面上写，10-31）
 *   myKind / theirKind：双方小人的款式
 *   myTable / theirTable：桌上（法阵里）双方那半边摆的是第几张牌（按落牌位置的顺序）；
 *   myRound / theirRound：摆的是哪一回合的牌（算甩出去的落点用，10-31）；myTossed：我亮了牌，我这半的牌甩出去（10-31）
 *   mySealed / theirSealed：我的牌蒙「已盖牌」/ 对面放一叠扣着的牌
 *   myReplay：回放上一回合时我亮过的牌 { round, slots }，没在回放是 null（10-31）
 *   canPick、blockedReason：现在能不能拿牌、不能的原因；onDeliver(index) → 收不收（boolean）、onTakeBack(index)、onHint(提示文字)
 *   onInspect({ side, index } 或 null)：要显示放大说明框的牌换了（10-31）
 *   hits：{ key, me, them, meDelta, themDelta } 换 key 时受伤的一方播受击，HP 变了（delta 不是 0）的一方头上飘数字（11-01 加 delta）；
 *   ending：'win' / 'lose' / null
 *   insets：{ top, bottom, side } 上下信息栏挡住的像素、左右各留的像素（宽屏右边有面板）；remoteRef、onMyState：同步用（对手的位置 / 我的位置）
 *   frameDiscard：竖屏时镜头也要把废弃区两摞包进来（10-31 第三次，电脑上传 true；手机竖屏用按钮看）
 *   walkInsets：{ top, bottom, left, right } 小人能走的范围要避开的界面（像素，11-05），范围是画面里看得见的地面减掉这些
 *   myEffects / theirEffects、round：双方身上的效果（带起止回合）和现在第几回合，小人身上的效果特效用（11-01）
 *   scene：这局用的场景（scenes.js，11-09）
 *   sceneReadyKey / onSceneReady(key, ready)：按对局和场景隔离的首帧通知，仙山先等静态纹理，供对战页延后横幅（11-17）
 * 11-10：画布打开影子（shadows），场景的太阳会给台子、栏杆、华表投影子
 */
const BattleScene = ({ sceneReadyKey, onSceneReady, ...props }) => {
  const scene = props.scene ?? sceneOf();
  const readyKey = sceneReadyKey ?? scene.id;
  const getResourcesState = scene.id === 'xianshan' ? getXianshanTextureLoadState : undefined;

  return (
    <Canvas
      shadows="percentage"
      dpr={[1, 1.5]}
      gl={{ alpha: true, antialias: true }}
      camera={{ fov: 40, near: 0.1, far: 100, position: [0, 8, 9] }}
    >
      <Battlefield {...props} />
      <SceneReady key={readyKey} sceneKey={readyKey} onReady={onSceneReady} getResourcesState={getResourcesState} />
    </Canvas>
  );
};

export default BattleScene;

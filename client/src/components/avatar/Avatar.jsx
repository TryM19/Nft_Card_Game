/**
 * Avatar —— 一个会动的 3D 小人（前端美化第 2 步，10-29）
 * 用法（放在 React Three Fiber 的 <Canvas> 里）：
 *   <Avatar kind="ember" action="attack" actionKey={n} facing={0} position={[0, 0, 0]} onActionEnd={...} />
 *   - kind：小人编号（avatars/catalog.js）
 *   - chibi：启用仙山棋盘伙伴造型。展示台与仙山战斗双方使用同一套模型。
 *   - action：idle 待机、walk 走路、attack 攻击、hit 受击、win 胜利、lose 失败
 *   - actionKey：同一个动作想再播一次时换个值（比如连续两次受击）
 *   - facing：朝向（弧度，0 = 脸朝 +z）；攻击往这个方向冲，受击往反方向退
 *   - onActionEnd：攻击、受击这种一次性动作播完时调一次，外面可以切回待机
 * 仙山伙伴用即梦原画生成的 GLB，局部待机和走路动画随模型载入。整体姿势及一次性回调由此处管理。
 * 10-30 加：每一帧把「在做什么动作、做了多久」交给模型（motionRef），四脚的星狐自己迈腿、趴下，焰灵输了火变小；
 *   模型上写了 gait = 'quadruped' 的（四脚走），走路不再一蹦一蹦、趴下不再往前栽。
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

import { BubbleModel, EmberModel, PebbleModel, StarfoxModel } from './models';
import JimengCompanion from './companions/JimengCompanion';
import { GroundShadow } from './parts';
import { createChibiMotion, sampleChibiMotion } from './chibiMotion';
import { angleDifference, companionSector, relativeGroundYaw } from './companionViews';

// 受击时闪的红色（叠在材质原来的自发光上）
const FLASH_COLOR = new THREE.Color(0.85, 0.08, 0.12);

const MODELS = {
  ember: EmberModel,
  bubble: BubbleModel,
  pebble: PebbleModel,
  starfox: StarfoxModel,
};

// 一次性动作的时长（秒），播完自动按待机算；pick 是战斗页拿牌、放牌时弯一下腰（10-30 加）
const ONE_SHOT_SECONDS = { attack: 0.75, hit: 0.6, pick: 0.45 };

/** 缓出：开始快、结束慢 */
const easeOut = (k) => 1 - (1 - k) * (1 - k);

/** 眨眼：每 3.6 秒眨一次，每次 0.14 秒；phase 让不同的小人不同时眨 */
const blinkOpen = (t, phase) => {
  const cycle = (t + phase) % 3.6;
  return cycle < 0.14 ? Math.abs(cycle - 0.07) / 0.07 : 1;
};

/** 这一帧实际在做的动作：攻击、受击这种一次性动作播完以后按待机算 */
const currentAction = (action, a) => (
  ONE_SHOT_SECONDS[action] !== undefined && a > ONE_SHOT_SECONDS[action] ? 'idle' : action
);

/**
 * 按动作和已经播了多久（a 秒）、总时间 t，算出这一帧的姿势：
 *   forward 往脸朝的方向前后移，side 往左右移，y 跳起来的高度，rx / rz 前后 / 左右歪，spin 额外转的角度，
 *   sy 竖直方向的缩放（< 1 是压扁），sxz 水平方向的缩放，open 睁眼程度，flash 闪红的程度。
 * gait 是 'quadruped'（四脚走）时，走路、趴下换成四脚的姿势（腿在模型里动）
 */
const poseFor = (action, a, t, gait) => {
  const pose = { forward: 0, side: 0, y: 0, rx: 0, rz: 0, spin: 0, sy: 1, sxz: 1, open: 1, flash: 0 };
  const quadruped = gait === 'quadruped';

  switch (currentAction(action, a)) {
    case 'walk': {
      if (quadruped) {
        // 四脚走：腿在模型里迈，身子只随每一步轻轻起伏、点头
        pose.y = Math.abs(Math.sin(t * 10)) * 0.035;
        pose.rx = Math.sin(t * 20) * 0.02;
        break;
      }

      const hop = Math.abs(Math.sin(t * 9));
      pose.y = hop * 0.13;
      pose.rz = Math.sin(t * 9) * 0.08;
      pose.sy = 0.92 + hop * 0.12;
      pose.sxz = 1.04 - hop * 0.06;
      break;
    }

    case 'attack': {
      if (a < 0.25) {
        // 蓄力：往后缩、压扁
        const k = a / 0.25;
        pose.forward = -0.18 * k;
        pose.sy = 1 - 0.15 * k;
        pose.sxz = 1 + 0.08 * k;
        pose.rx = -0.15 * k;
      } else if (a < 0.4) {
        // 冲出去：往前扑、拉长
        const k = (a - 0.25) / 0.15;
        pose.forward = -0.18 + 0.7 * k;
        pose.sy = 0.85 + 0.3 * k;
        pose.sxz = 1.08 - 0.12 * k;
        pose.rx = -0.15 + 0.45 * k;
      } else {
        // 收回来
        const k = easeOut((a - 0.4) / 0.35);
        pose.forward = 0.52 * (1 - k);
        pose.sy = 1.15 - 0.15 * k;
        pose.sxz = 0.96 + 0.04 * k;
        pose.rx = 0.3 * (1 - k);
      }

      break;
    }

    case 'hit': {
      // 被打退一小步、左右抖、闪红、眯眼，越到后面越轻
      const k = a / 0.6;
      const left = 1 - k;
      pose.forward = -0.3 * Math.sin(Math.min(k * 3, 1) * Math.PI / 2) * left;
      pose.side = Math.sin(a * 70) * 0.05 * left;
      pose.rx = -0.2 * left;
      pose.sy = 1 - 0.12 * left;
      pose.flash = left * left;
      pose.open = 0.25;
      break;
    }

    case 'pick': {
      // 拿牌、放牌：往前弯一下腰、稍微压扁，再直起来（四脚的弯得少一点）
      const bend = Math.sin(Math.min(a / ONE_SHOT_SECONDS.pick, 1) * Math.PI);
      pose.rx = (quadruped ? 0.22 : 0.4) * bend;
      pose.sy = 1 - 0.1 * bend;
      pose.sxz = 1 + 0.04 * bend;
      break;
    }

    case 'win': {
      // 一直跳，跳的时候转圈
      const hop = Math.abs(Math.sin(a * 5));
      pose.y = hop * 0.45;
      pose.spin = a * 3;
      pose.sy = 1 + hop * 0.08;
      pose.sxz = 1 - hop * 0.04;
      break;
    }

    case 'lose': {
      // 慢慢趴下、闭眼，然后一直保持
      const k = Math.min(a / 0.6, 1);

      if (quadruped) {
        // 四脚趴下：腿和身子在模型里放平，这里只稍微压扁、闭眼
        pose.sy = 1 - 0.06 * k;
        pose.open = 1 - 0.85 * k;
        break;
      }

      pose.sy = 1 - 0.28 * k;
      pose.sxz = 1 + 0.1 * k;
      pose.rx = 0.35 * k;
      pose.open = 1 - 0.85 * k;
      break;
    }

    default: {
      // 待机：轻轻地一呼一吸
      const breath = Math.sin(t * 2.4);
      pose.y = (breath + 1) * 0.015;
      pose.sy = 1 + breath * 0.03;
      pose.sxz = 1 - breath * 0.015;
    }
  }

  return pose;
};

/** 一个会动的小人（参数见文件开头） */
const Avatar = ({ kind, chibi = false, boardView = false, action = 'idle', actionKey = 0, facing = 0, onActionEnd, ...groupProps }) => {
  const rig = useRef();
  const body = useRef();
  const shadow = useRef();
  const openRef = useRef(1);
  const motionRef = useRef({ action: 'idle', a: 0, t: 0, progress: 0, key: 0 });
  const chibiRig = useMemo(() => (chibi ? createChibiMotion() : null), [chibi, kind]);
  const materials = useRef([]);
  const startedAt = useRef(0);
  const ended = useRef(false);
  const blinkPhase = useRef(Math.random() * 3.6);
  const Model = Object.hasOwn(MODELS, kind) ? MODELS[kind] : MODELS.ember;
  const view = useMemo(() => ({
    parent: new THREE.Quaternion(), camera: new THREE.Quaternion(), offset: new THREE.Quaternion(),
    tilt: new THREE.Euler(0, 0, 0, 'YXZ'), heading: new THREE.Vector3(), right: new THREE.Vector3(),
  }), []);

  // 换了动作（或者同一个动作再播一次）：从头开始计时
  useEffect(() => {
    startedAt.current = performance.now() / 1000;
    ended.current = false;
  }, [action, actionKey]);

  // 换了小人：重新收集受击时要闪红的材质，记下它们原来的自发光颜色（闪完要回到原样）。
  // 原来的颜色存在这里的 ref 里，不存在材质的 userData 上：重新渲染时 userData 会被换成新对象，存的东西就丢了
  useEffect(() => {
    const list = [];

    rig.current.traverse((object) => {
      const { material } = object;
      if (material?.userData?.flashable && material.emissive) list.push({ material, base: material.emissive.clone() });
    });

    materials.current = list;
  }, [kind, chibi]);

  // 每一帧：算姿势 → 告诉模型在做什么动作 → 摆好小人 → 阴影跟着走 → 闪红 → 一次性动作播完通知外面
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const a = performance.now() / 1000 - startedAt.current;
    const duration = ONE_SHOT_SECONDS[action];
    const motion = motionRef.current;
    motion.action = currentAction(action, a);
    if (chibi && motion.action === 'attack') motion.action = 'idle';
    motion.a = a;
    motion.t = t + blinkPhase.current;
    motion.progress = duration ? Math.min(1, a / duration) : 0;
    motion.key = actionKey;
    const pose = chibiRig ? sampleChibiMotion(chibiRig, kind, motion) : poseFor(action, a, t, Model.gait);

    // 前后、左右的位移都按脸朝的方向换算到场景坐标
    const sin = Math.sin(facing);
    const cos = Math.cos(facing);
    rig.current.position.set(sin * pose.forward + cos * pose.side, pose.y, cos * pose.forward - sin * pose.side);
    if (chibi) {
      // 真实行进方向选择即梦画稿，和该画稿之间的小角度差由浅浮雕视差补足。
      rig.current.parent.getWorldQuaternion(view.parent);
      state.camera.getWorldQuaternion(view.camera);
      const turn = facing + pose.spin;
      view.heading.set(Math.sin(turn), 0, Math.cos(turn)).applyQuaternion(view.parent);
      view.right.set(1, 0, 0).applyQuaternion(view.camera);
      const yaw = relativeGroundYaw(view.heading, view.right);
      motion.sector = companionSector(yaw, motion.sector);
      const parallax = Math.sin(angleDifference(yaw, motion.sector.yaw)) * 0.58;
      view.tilt.set(pose.rx * (boardView ? 0.55 : 1), parallax, pose.rz);
      view.offset.setFromEuler(view.tilt);
      rig.current.quaternion.copy(view.parent.invert()).multiply(view.camera).multiply(view.offset);
    } else {
      rig.current.rotation.set(pose.rx, facing + pose.spin, pose.rz);
    }
    body.current.scale.set(pose.sxz, pose.sy, pose.sxz);
    openRef.current = Math.min(pose.open, blinkOpen(t, blinkPhase.current));

    // 跳得越高，阴影越小越淡
    shadow.current.position.x = rig.current.position.x;
    shadow.current.position.z = rig.current.position.z;
    shadow.current.scale.setScalar(1.1 * (1 - Math.min(pose.y, 0.5) * 0.8));

    materials.current.forEach(({ material, base }) => material.emissive.copy(base).lerp(FLASH_COLOR, pose.flash));

    if (duration !== undefined && a > duration && !ended.current) {
      ended.current = true;
      onActionEnd?.(action);
    }
  }, chibi ? -1 : 0); // 先更新动作时间，再由局部形变读取同一帧的状态。

  return (
    <group {...groupProps}>
      {/* 旋转顺序 YXZ：先转朝向，再在小人自己的方向上前后歪（往前扑、趴下） */}
      <group ref={rig} rotation-order="YXZ">
        <group ref={body}>
          {chibi
            ? <JimengCompanion kind={kind} motionRef={motionRef} />
            : <Model openRef={openRef} motionRef={motionRef} chibi={false} />}
        </group>
      </group>
      <GroundShadow shadowRef={shadow} />
    </group>
  );
};

export default Avatar;

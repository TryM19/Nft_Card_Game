/**
 * AvatarStage —— 小人展示台（前端美化第 2 步，10-29）
 * 一排发光的台子，每个台子上站一款小人，背景是首页同款的星云和星空。
 *   - 点一个小人就选中它（onSelect）：选中的往前站一点、变大一点，台子的光圈更亮、一直慢慢闪
 *   - action / actionKey 控制选中的小人做什么动作（预览待机、走路、攻击……），其他小人一直待机
 *   - 鼠标放在小人上时变成手形
 * 这个文件里有 three.js，页面里要懒加载它。
 */
import React, { useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';

import Avatar from './Avatar';
import { portraitYaw } from './companionViews';
import { StudioEnvironment } from './parts';
import { AVATARS } from '../../avatars/catalog';
import { Nebula, Starfield } from '../landing/HeroScene';

const SPACING = 1.60; // 给松枝、耳尖和彗尾留出轮廓间隙。

/** 一个台子：深色圆柱 + 发光圆环；selected 时圆环更亮、轻轻闪 */
const Pedestal = ({ selected, color }) => {
  const ring = useRef();

  // 选中的台子光圈一亮一暗
  useFrame((state) => {
    const pulse = 0.75 + Math.sin(state.clock.elapsedTime * 3) * 0.25;
    ring.current.opacity = selected ? pulse : 0.3;
  });

  return (
    <group>
      <mesh position={[0, -0.07, 0]}>
        <cylinderGeometry args={[0.56, 0.62, 0.14, 48]} />
        <meshStandardMaterial color="#1b1233" roughness={0.6} metalness={0.3} />
      </mesh>
      <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.5, 0.58, 64]} />
        <meshBasicMaterial ref={ring} color={color} transparent toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
};

/** 一个站在台子上的小人：选中时往前站、变大；悬停时鼠标变手形；点击时通知外面选中 */
const Slot = ({ avatar, index, count, selected, action, actionKey, onSelect, onActionEnd }) => {
  const group = useRef();
  const [hovered, setHovered] = useState(false);
  const x = (index - (count - 1) / 2) * SPACING;

  // 选中的小人往前站 0.35、放大到 1.15 倍，用缓动慢慢过去
  useFrame(() => {
    const targetZ = selected ? 0.35 : 0;
    const targetScale = selected ? 1.15 : hovered ? 1.05 : 1;
    group.current.position.z += (targetZ - group.current.position.z) * 0.12;
    group.current.scale.setScalar(group.current.scale.x + (targetScale - group.current.scale.x) * 0.12);
  });

  /** 鼠标进入：记下悬停、鼠标变手形 */
  const onPointerOver = (event) => {
    event.stopPropagation();
    setHovered(true);
    document.body.style.cursor = 'pointer';
  };

  /** 鼠标离开：恢复 */
  const onPointerOut = () => {
    setHovered(false);
    document.body.style.cursor = '';
  };

  /** 点击：选中这一款 */
  const onClick = (event) => {
    event.stopPropagation();
    onSelect?.(avatar.id);
  };

  return (
    <group ref={group} position={[x, 0, 0]} onPointerOver={onPointerOver} onPointerOut={onPointerOut} onClick={onClick}>
      <Pedestal selected={selected} color={avatar.color} />
      <Avatar
        kind={avatar.id}
        chibi
        facing={portraitYaw(avatar.id)}
        action={selected ? action : 'idle'}
        actionKey={selected ? actionKey : 0}
        onActionEnd={selected ? onActionEnd : undefined}
      />
    </group>
  );
};

// 镜头竖直视角的一半（度），和 Canvas 的 fov 一致
const HALF_FOV = 20;
// 四个台子加两边留白的一半宽度：镜头至少要拉到这么远，四个小人才都在画面里
const STAGE_HALF_WIDTH = 3.45;
const STAGE_DISTANCE = 7.45; // 为选中伙伴的火冠和松梢在标题下方留白。

/**
 * 镜头：从斜上方看着台子，看的点比小人低一点，小人就排在画面中间偏上（下面留给名字和按钮）；
 * 窗口越窄镜头拉得越远，保证四个小人都在画面里；跟着鼠标稍微转一点
 */
const StageCamera = () => {
  // 每一帧：按宽高比算出要拉多远，再让镜头缓动过去
  useFrame(({ camera, pointer, size }) => {
    const aspect = size.width / Math.max(size.height, 1);
    const fitDistance = STAGE_HALF_WIDTH / (Math.tan(THREE.MathUtils.degToRad(HALF_FOV)) * aspect);
    const distance = Math.max(STAGE_DISTANCE, fitDistance);

    camera.position.x += (pointer.x * 0.6 - camera.position.x) * 0.04;
    camera.position.y += (1.8 + pointer.y * 0.25 - camera.position.y) * 0.04;
    camera.position.z += (distance - camera.position.z) * 0.08;
    camera.lookAt(0, 0.17, 0);
  });

  return null;
};

/**
 * 展示台画布。
 *   selected：选中的小人编号；onSelect(id)：点了某个小人
 *   action、actionKey、onActionEnd：选中的小人的动作（见 Avatar.jsx）
 */
const AvatarStage = ({ selected, onSelect, action, actionKey, onActionEnd }) => (
  <Canvas dpr={[1, 1.5]} camera={{ position: [0, 1.8, STAGE_DISTANCE], fov: 40, far: 200 }}>
    <Nebula />
    <Starfield />

    {/* 灯光：环境反射（光泽材质的柔和高光）+ 天光 + 主光 + 背后两盏彩色轮廓光（紫、青），小人边缘会亮一圈 */}
    <StudioEnvironment intensity={0.4} />
    <hemisphereLight args={['#e4dcff', '#2a1745', 0.35]} />
    <directionalLight position={[2.5, 4, 4]} intensity={1.05} />
    <directionalLight position={[-3, 2.5, -3]} intensity={1.1} color="#c084fc" />
    <directionalLight position={[3, 2, -3]} intensity={0.8} color="#67e8f9" />

    {AVATARS.map((avatar, index) => (
      <Slot
        key={avatar.id}
        avatar={avatar}
        index={index}
        count={AVATARS.length}
        selected={avatar.id === selected}
        action={action}
        actionKey={actionKey}
        onSelect={onSelect}
        onActionEnd={onActionEnd}
      />
    ))}

    <StageCamera />
  </Canvas>
);

export default AvatarStage;

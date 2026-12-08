/**
 * 「灵契仙山」的全景远景（2026-11-13，UI 重构：用即梦生成的美术素材）：
 * 一张 3840 × 1920 的 720° 全景（即梦「720 全景」从远景 1 号扩出来的，来源见 assets/scenes/来源.md），
 * 贴在一个大球里面，当成石台后面最远处的远山、楼阁、飞瀑和云海。
 *
 * 镜头是斜着往下看 45° 的（BattleScene 的 BattleCamera），如果全景老老实实水平摆，画面里只看得到全景水平线以下的云，
 * 山和楼阁都在画面外面。所以这里像游戏里常见的「远景板」那样处理：
 *   - 球心一直跟着镜头（镜头会按窗口大小前后挪），球离所有东西都一样远；
 *   - 整个球跟镜头一起往下倾 45°（再按 LIFT 微调），镜头看过去，全景的水平线就落在画面中间偏上，
 *     石台后面露出来的是远山和天空。镜头固定不转，所以不会穿帮。
 * 近处的云海平面到远处会慢慢变透明，好把它露出来（见 Sky.jsx 的 CloudSea 的 fade）。
 * 球不受雾和灯光影响、不写深度、最先画，所以永远在所有东西的后面。
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

import { bindEnvironment } from '../environmentBinding';
import { usePanoramaTexture } from './panoramaTexture';

// 球的半径：比台子、石峰离镜头都远，又在镜头的远裁剪面（100）以内
const RADIUS = 70;

// 绕竖轴转多少：让全景的正中（原来的远景 1 号那一块）落在台子正后方，也就是镜头看过去的方向
const TURN = -Math.PI / 2;

// 往下倾多少：镜头往下看 45°，球也倾 45°，全景的水平线就在画面正中
const TILT = -Math.PI / 4;

// 在 TILT 上再微调多少（弧度）：正数让水平线往上挪（多露出下面的山和云海），负数往下挪（多露出天空）。
// 石台挡住了画面中间，只有上沿和两边露得出来，所以把水平线抬高 12°，让山和楼阁那一圈落在上沿
const LIFT = THREE.MathUtils.degToRad(12);

/** 用背景球的同一方向生成反射；无论转换成功或抛错，都恢复渲染器状态并释放转换用资源。 */
const createPanoramaReflection = (gl, texture) => {
  const previous = {
    target: gl.getRenderTarget(),
    cubeFace: gl.getActiveCubeFace(),
    mip: gl.getActiveMipmapLevel(),
    xr: gl.xr.enabled,
    autoClear: gl.autoClear,
    toneMapping: gl.toneMapping,
  };

  const geometry = new THREE.SphereGeometry(10, 96, 48);
  geometry.scale(-1, 1, 1);
  const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
  const environmentScene = new THREE.Scene();
  const sphere = new THREE.Mesh(geometry, material);
  sphere.rotation.set(TILT + LIFT, TURN, 0);
  environmentScene.add(sphere);
  const generator = new THREE.PMREMGenerator(gl);

  try {
    return generator.fromScene(environmentScene, 0.02);
  } finally {
    generator.dispose();
    geometry.dispose();
    material.dispose();
    gl.xr.enabled = previous.xr;
    gl.autoClear = previous.autoClear;
    gl.toneMapping = previous.toneMapping;
    gl.setRenderTarget(previous.target, previous.cubeFace, previous.mip);
  }
};

/** 全景与背景共用纹理；反射就绪后通知上层撤去临时天光，转换所需的中间资源立即释放。 */
export const PanoramaEnvironment = ({ intensity, onReady }) => {
  const { gl, scene } = useThree();
  const texture = usePanoramaTexture();

  // 图片成功加载后生成一次反射；远景图还未就绪时保留上层提供的基础照明。
  useEffect(() => {
    if (!texture) {
      onReady?.(false);
      return undefined;
    }

    let target;

    try {
      target = createPanoramaReflection(gl, texture);
    } catch (error) {
      onReady?.(false);
      console.warn('仙山全景反射生成失败，保留基础天光环境。', error);
      return undefined;
    }

    const release = bindEnvironment(scene, target.texture, intensity);
    onReady?.(true);

    // 先撤销当前环境引用，再释放贴图，避免恢复已卸载的临时天光。
    return () => {
      release();
      target.dispose();
    };
  }, [gl, scene, intensity, texture, onReady]);

  return null;
};

/** 全景球：几何体左右翻过来（从里面看，贴图才不是反的）；贴图和几何体只做一次，卸载时还给显卡 */
const Panorama = () => {
  const mesh = useRef();
  const texture = usePanoramaTexture();

  // 球体几何只创建一次，图片纹理由共享加载器按引用计数管理。
  const geometry = useMemo(() => {
    const sphere = new THREE.SphereGeometry(RADIUS, 96, 48);
    sphere.scale(-1, 1, 1);
    return sphere;
  }, []);

  // 卸载时只释放背景球自己的几何体。
  useEffect(() => () => {
    geometry.dispose();
  }, [geometry]);

  // 每一帧：球心挪到镜头的位置
  useFrame(({ camera }) => {
    if (mesh.current) {
      mesh.current.position.copy(camera.position);
    }
  });

  if (!texture) {
    return null;
  }

  return (
    <mesh ref={mesh} geometry={geometry} rotation={[TILT + LIFT, TURN, 0]} renderOrder={-1}>
      <meshBasicMaterial map={texture} fog={false} depthWrite={false} toneMapped={false} />
    </mesh>
  );
};

export default Panorama;

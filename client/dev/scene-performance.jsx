/**
 * 仙山资源测量页：画布常驻，反复挂载 / 卸载正式环境，观察纹理、几何体、着色程序与环境反射引用。
 * 每秒把 gl.info 与帧间隔写到可见面板；帧耗时仅为当前浏览器观察值，不作为严格性能基准。
 * 不画 HUD、手牌或角色，不连接钱包；本页只在 Vite 开发服务中使用。
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

import SceneEnvironment from '../src/components/battle/environments';
import { getXianshanTextureLoadState } from '../src/components/battle/environments/xianshan/textureLoading';
import SceneReady from '../src/components/battle/SceneReady';
import { sceneOf } from '../src/components/battle/scenes';

// 固定镜头、像素比和采样间隔，让改动前后的测量条件一致。
const SCENE = sceneOf('xianshan');
const CAMERA = [0, 12, 16];
const SAMPLE_SECONDS = 1;
const INITIAL_METRICS = { status: '等待第一组采样' };

/** 把镜头对准场地中心；不随环境卸载而移动。 */
const ProbeCamera = () => {
  const { camera } = useThree();

  // 画布初始化后固定朝向。
  useEffect(() => {
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
  }, [camera]);

  return null;
};

/** 每秒读取上一帧的渲染统计；环境被卸载后仍继续采样，因此能看到释放后的状态。 */
const ResourceProbe = ({ onMetrics }) => {
  const sample = useRef({ seconds: 0, frames: 0, longest: 0 });

  // useFrame 位于本帧绘制前，此处 gl.info.render 对应上一帧的统计。
  useFrame((state, delta) => {
    const { gl, scene } = state;
    const interval = sample.current;
    interval.seconds += delta;
    interval.frames += 1;
    interval.longest = Math.max(interval.longest, delta);
    if (interval.seconds < SAMPLE_SECONDS) return;

    const environment = scene.environment;

    onMetrics({
      textures: gl.info.memory.textures,
      geometries: gl.info.memory.geometries,
      programs: gl.info.programs?.length ?? 0,
      calls: gl.info.render.calls,
      triangles: gl.info.render.triangles,
      contextLost: gl.getContext().isContextLost(),
      environment: environment ? environment.uuid : null,
      environmentIntensity: scene.environmentIntensity,
      loading: getXianshanTextureLoadState(),
      framesInSample: interval.frames,
      sampleSeconds: Number(interval.seconds.toFixed(3)),
      meanFrameMs: Number(((interval.seconds * 1000) / interval.frames).toFixed(2)),
      longestFrameMs: Number((interval.longest * 1000).toFixed(2)),
    });

    sample.current = { seconds: 0, frames: 0, longest: 0 };
  });

  return null;
};

/** 常驻画布与可见统计面板：三个按钮只改变环境子树的挂载状态。 */
const PerformancePreview = () => {
  const [mounted, setMounted] = useState(true);
  const [generation, setGeneration] = useState(1);
  const [metrics, setMetrics] = useState(INITIAL_METRICS);
  const [readyKey, setReadyKey] = useState(null);
  const [readyEvents, setReadyEvents] = useState([]);
  const sceneKey = `xianshan:${generation}`;

  /** 记录正式首帧探针的通知顺序，便于检查卸载 / 再加载没有旧回调混入。 */
  const recordReady = useCallback((key, ready) => {
    setReadyKey((current) => (ready ? key : current === key ? null : current));
    setReadyEvents((current) => [...current.slice(-11), { key, ready }]);
  }, []);

  /** 卸载环境，保留渲染器和统计组件，便于观察释放后的显存对象数。 */
  const unloadEnvironment = () => setMounted(false);

  /** 加载新一代环境，重新执行正式环境的加载与初始化。 */
  const loadEnvironment = () => {
    setGeneration((current) => current + 1);
    setMounted(true);
  };

  /** 保持画布不变，借 key 让 React 卸载旧环境并立即挂载新环境。 */
  const remountEnvironment = () => setGeneration((current) => current + 1);

  return (
    <main style={{ width: '100%', height: '100%', background: SCENE.page }}>
      <Canvas
        shadows={{ type: THREE.PCFShadowMap }}
        dpr={1}
        gl={{ alpha: true, antialias: true }}
        camera={{ position: CAMERA, fov: 40, near: 0.1, far: 100 }}
      >
        <ProbeCamera />
        {mounted && <SceneEnvironment key={generation} scene={SCENE} />}
        {mounted && (
          <SceneReady
            key={sceneKey}
            sceneKey={sceneKey}
            onReady={recordReady}
            getResourcesState={getXianshanTextureLoadState}
          />
        )}
        <ResourceProbe onMetrics={setMetrics} />
      </Canvas>

      <section className="probe" aria-label="仙山资源测量">
        <h1>仙山资源测量（开发用）</h1>
        <nav aria-label="环境挂载控制">
          <button type="button" onClick={unloadEnvironment} disabled={!mounted}>卸载环境</button>
          <button type="button" onClick={loadEnvironment} disabled={mounted}>加载环境</button>
          <button type="button" onClick={remountEnvironment} disabled={!mounted}>重新挂载</button>
        </nav>
        <pre role="status" aria-live="off">
          {JSON.stringify({ mounted, generation, ready: readyKey === sceneKey, readyEvents, ...metrics }, null, 2)}
        </pre>
        <p>每秒采样；卸载后等待至少一秒读取。帧间隔为观察值，包含浏览器调度，不是严格性能基准。</p>
      </section>
    </main>
  );
};

// 开发入口支持热更新，旧树卸载后再创建新树，避免重复 createRoot。
const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(<PerformancePreview />);

if (import.meta.hot) {
  import.meta.hot.dispose(() => root.unmount());
}

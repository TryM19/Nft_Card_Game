/**
 * 战场首帧通知：useFrame 后安排下一次浏览器帧，确认渲染器已画过一帧再通知对战页。
 * sceneKey 隔离对局 / 场景，卸载取消未发出的通知；仙山还等待作用域内静态纹理完成或失败，不等待卡面服务。
 */
import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';

/** 每次挂载只发一次首帧就绪；上下文丢失或还没有绘制时继续等待，不使用固定延迟放行。 */
const SceneReady = ({ sceneKey, onReady, getResourcesState }) => {
  const lifecycle = useRef({ active: false, queued: false, ready: false, frame: null });

  // 新挂载先标为未就绪，旧场景离开时取消回调，避免晚到的 rAF 触发下一场横幅。
  useEffect(() => {
    const current = lifecycle.current;
    current.active = true;
    current.queued = false;
    current.ready = false;
    onReady?.(sceneKey, false);

    /** 取消尚未执行的浏览器帧，并清掉当前实例的就绪状态。 */
    return () => {
      current.active = false;

      if (current.frame !== null) {
        cancelAnimationFrame(current.frame);
        current.frame = null;
      }

      onReady?.(sceneKey, false);
    };
  }, [sceneKey, onReady, getResourcesState]);

  // R3F 在 useFrame 之后才执行 gl.render；下一次 rAF 再确认绘制计数，避免提前消耗横幅动画。
  useFrame(({ gl }) => {
    const current = lifecycle.current;

    if (!onReady || !current.active || current.queued || current.ready || gl.getContext().isContextLost()) return;

    const resources = getResourcesState?.();
    if (resources?.pending > 0) return;

    const resourceGeneration = resources?.generation;
    const beforeRender = gl.info.render.frame;
    current.queued = true;

    /** 实际绘制过且实例仍有效时，才将这次画布标为就绪。 */
    current.frame = requestAnimationFrame(() => {
      current.frame = null;
      current.queued = false;

      if (!current.active || gl.getContext().isContextLost() || gl.info.render.frame <= beforeRender) return;

      // 排队期间若有新贴图开始、完成或失败，重等一帧，确保绘制对应这一批资源状态。
      const resourcesAfterRender = getResourcesState?.();

      if (resourcesAfterRender?.pending > 0 || resourcesAfterRender?.generation !== resourceGeneration) return;

      current.ready = true;
      onReady(sceneKey, true);
    });
  });

  return null;
};

export default SceneReady;

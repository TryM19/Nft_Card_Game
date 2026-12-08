/**
 * 仙山图片加载状态：沿用原 TextureLoader 和缓存，只记录本场景未完成的请求。
 * 背景、石台和透明物件统一登记；成功、失败或加载中被释放都结束等待，不改全局 LoadingManager。
 * generation 在请求集合变化时递增，首帧探针据此确认最后一次加载完成后又绘制过一帧。
 */
import * as THREE from 'three';

const pendingLoads = new Set();
let generation = 0;

/** 读取当前仙山加载批次；不订阅 React 状态，由画布在绘制前后检查。 */
export const getXianshanTextureLoadState = () => ({ pending: pendingLoads.size, generation });

/** 创建可撤销的等待记录；成功、失败和 dispose 共用同一个幂等结束函数。 */
const beginXianshanTextureLoad = () => {
  const ticket = {};
  pendingLoads.add(ticket);
  generation += 1;

  /** 一份请求只结束一次，迟到的图片回调不会影响新一批加载。 */
  return () => {
    if (!pendingLoads.delete(ticket)) return;

    generation += 1;
  };
};

/** 保留 TextureLoader 的参数和返回纹理，同时跟踪异步完成；资源释放仍归原创建者管理。 */
export const loadXianshanTexture = (url, onLoad, onProgress, onError) => {
  const finish = beginXianshanTextureLoad();
  let texture;

  /** 移除加载等待和一次性的 dispose 监听，防止晚到回调重复改变计数。 */
  const settle = () => {
    finish();
    texture?.removeEventListener('dispose', settle);
  };

  /** ImageLoader 已把图片写入纹理后通知原调用方，随后可等待一次真实绘制。 */
  const loaded = (result) => {
    settle();
    onLoad?.(result);
  };

  /** 缺图也结束等待，交给原有错误回调处理；普通材质继续使用基础颜色。 */
  const failed = (error) => {
    settle();

    if (onError) onError(error);
    else console.warn('仙山贴图加载失败，继续使用基础材质。', url);
  };

  try {
    texture = new THREE.TextureLoader().load(url, loaded, onProgress, failed);
    texture.addEventListener('dispose', settle);
    return texture;
  } catch (error) {
    settle();
    throw error;
  }
};

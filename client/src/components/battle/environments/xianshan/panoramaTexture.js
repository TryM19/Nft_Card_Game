/**
 * 仙山全景纹理的共享加载：背景球与环境反射共用同一个 Texture，避免重复上传同一张图。
 * 按使用者计数，最后一个组件离开时释放；加载失败时返回空值，让临时天光继续工作。
 */
import { useEffect, useState } from 'react';
import * as THREE from 'three';

import panoramaUrl from '../../../../assets/scenes/xianshan-panorama.jpg';
import { loadXianshanTexture } from './textureLoading';

let shared = null;

/** 建立一份可被背景与反射订阅的加载记录，成功或失败都通知当前仍在使用的组件。 */
const createEntry = () => {
  const entry = { texture: null, loaded: false, users: 0, listeners: new Set() };

  /** 图片解码成功后才把纹理交给反射生成器，避免用空图制作 PMREM。 */
  const onLoad = () => {
    entry.loaded = true;
    entry.listeners.forEach((notify) => notify(entry.texture));
  };

  /** 图片失败时保留原天光，不让场景因远景图失败而丢失基础照明。 */
  const onError = () => {
    entry.listeners.forEach((notify) => notify(null));
    console.warn('仙山全景加载失败，保留基础天光环境。');
  };

  entry.texture = loadXianshanTexture(panoramaUrl, onLoad, undefined, onError);
  entry.texture.colorSpace = THREE.SRGBColorSpace;
  entry.texture.anisotropy = 4;
  return entry;
};

/** 获取已加载的共享纹理；组件卸载时退订，最后一位使用者负责释放显存。 */
export const usePanoramaTexture = () => {
  const [texture, setTexture] = useState(null);

  // 不把纹理放到永久模块缓存中：重新进入仙山时应当拥有新的有效资源。
  useEffect(() => {
    const entry = shared ?? createEntry();
    shared = entry;
    entry.users += 1;
    entry.listeners.add(setTexture);

    if (entry.loaded) {
      setTexture(entry.texture);
    }

    /** 解除当前组件的引用，避免晚到的加载回调更新已卸载组件。 */
    return () => {
      entry.listeners.delete(setTexture);
      entry.users -= 1;

      if (entry.users === 0) {
        entry.texture.dispose();

        if (shared === entry) {
          shared = null;
        }
      }
    };
  }, []);

  return texture;
};

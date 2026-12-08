/**
 * 仙山加载等待的回归检查：验证图片成功、失败、提前释放和同步异常都会结束等待。
 * 替换 TextureLoader 的图片传输层，保留真实 Texture 的 dispose 事件；不依赖浏览器或网络。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from '../../client/node_modules/three/build/three.module.js';

import {
  getXianshanTextureLoadState, loadXianshanTexture,
} from '../../client/src/components/battle/environments/xianshan/textureLoading.js';

/** 记录真实纹理及加载回调，让各测试可控制图片完成顺序。 */
const stubLoader = (context) => {
  const requests = [];

  // 只替换网络请求，不替换 Texture 的事件和资源生命周期。
  context.mock.method(THREE.TextureLoader.prototype, 'load', (url, onLoad, onProgress, onError) => {
    const texture = new THREE.Texture();
    requests.push({ url, texture, onLoad, onProgress, onError });
    return texture;
  });

  return requests;
};

// 等待所有同批图片；完成一个请求不能提前放行其他仍在加载的贴图。
test('多张图片分别完成后才结束等待，原回调收到同一纹理', (context) => {
  const requests = stubLoader(context);
  const initial = getXianshanTextureLoadState();
  let result;
  const texture = loadXianshanTexture('slab.jpg', (loaded) => { result = loaded; });
  const second = loadXianshanTexture('panorama.jpg');
  assert.equal(getXianshanTextureLoadState().pending, initial.pending + 2);
  requests[0].onLoad(texture);
  assert.equal(result, texture);
  assert.equal(getXianshanTextureLoadState().pending, initial.pending + 1);
  requests[1].onLoad(second);
  assert.equal(getXianshanTextureLoadState().pending, initial.pending);
  assert.ok(getXianshanTextureLoadState().generation > initial.generation);
  texture.dispose();
  second.dispose();
});

// 缺图是可降级的结果，不能让开场横幅永久等待，也要保留调用方的错误处理。
test('图片失败时结束等待并调用原错误处理', (context) => {
  const requests = stubLoader(context);
  let received;
  const initial = getXianshanTextureLoadState().pending;
  const texture = loadXianshanTexture('missing.jpg', undefined, undefined, (error) => { received = error; });
  const error = new Error('missing');
  requests[0].onError(error);
  assert.equal(received, error);
  assert.equal(getXianshanTextureLoadState().pending, initial);
  texture.dispose();
});

// 旧场景提前退出以后，新一轮请求必须保留；旧图片的迟到回调不能重复减计数。
test('提前释放后迟到的旧回调不影响新加载', (context) => {
  const requests = stubLoader(context);
  const initial = getXianshanTextureLoadState().pending;
  const old = loadXianshanTexture('old.jpg');
  old.dispose();
  const current = loadXianshanTexture('current.jpg');
  const generation = getXianshanTextureLoadState().generation;
  requests[0].onLoad(old);
  assert.equal(getXianshanTextureLoadState().pending, initial + 1);
  assert.equal(getXianshanTextureLoadState().generation, generation);
  requests[1].onLoad(current);
  assert.equal(getXianshanTextureLoadState().pending, initial);
  current.dispose();
});

// 图片传输层还没返回纹理就抛错，也不能遗留一份永远无法结束的等待记录。
test('同步加载异常不遗留等待记录', (context) => {
  const initial = getXianshanTextureLoadState().pending;

  // 模拟底层在建立请求时失败。
  context.mock.method(THREE.TextureLoader.prototype, 'load', () => {
    throw new Error('load failed');
  });

  assert.throws(() => loadXianshanTexture('broken.jpg'), /load failed/);
  assert.equal(getXianshanTextureLoadState().pending, initial);
});

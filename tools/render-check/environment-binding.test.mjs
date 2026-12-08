/**
 * 环境反射交接的回归检查：验证临时天光与异步全景按任意顺序卸载，均不会恢复已撤销的贴图。
 * 用 Node 内置测试运行，不需要 WebGL 或额外依赖。
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { bindEnvironment } from '../../client/src/components/battle/environments/environmentBinding.js';

/** 创建仅包含绑定接口所需字段的场景，保留原环境以检查恢复结果。 */
const createScene = () => ({ environment: { name: 'original' }, environmentIntensity: 0.4 });

// 模拟 React 在全景激活以后先卸载临时天光，随后才卸载全景。
test('先卸载临时天光时保留全景，最后恢复原环境', () => {
  const scene = createScene();
  const original = scene.environment;
  const fallback = { name: 'fallback' };
  const panorama = { name: 'panorama' };
  const releaseFallback = bindEnvironment(scene, fallback, 0.5);
  const releasePanorama = bindEnvironment(scene, panorama, 0.7);

  releaseFallback();
  assert.equal(scene.environment, panorama);
  assert.equal(scene.environmentIntensity, 0.7);
  releasePanorama();
  assert.equal(scene.environment, original);
  assert.equal(scene.environmentIntensity, 0.4);
});

// 全景先离开时，临时环境还活着，应恢复它而不是跳回初始空环境。
test('先卸载全景时恢复仍存活的天光', () => {
  const scene = createScene();
  const original = scene.environment;
  const fallback = { name: 'fallback' };
  const releaseFallback = bindEnvironment(scene, fallback, 0.5);
  const releasePanorama = bindEnvironment(scene, { name: 'panorama' }, 0.7);

  releasePanorama();
  assert.equal(scene.environment, fallback);
  assert.equal(scene.environmentIntensity, 0.5);
  releaseFallback();
  assert.equal(scene.environment, original);
});

// 离开仙山后，其他环境可能直接接管同一场景；旧清理不能把它覆盖。
test('清理不会覆盖外部后来设置的环境', () => {
  const scene = createScene();
  const release = bindEnvironment(scene, { name: 'panorama' }, 0.7);
  const external = { name: 'new-owner' };
  scene.environment = external;
  scene.environmentIntensity = 0.9;

  release();
  assert.equal(scene.environment, external);
  assert.equal(scene.environmentIntensity, 0.9);
});

// 防止重复清理删掉新场景的一层绑定。
test('重复清理安全，新一轮挂载重新记录基础环境', () => {
  const scene = createScene();
  const original = scene.environment;
  const release = bindEnvironment(scene, { name: 'first' }, 0.7);
  release();
  release();
  const releaseNext = bindEnvironment(scene, { name: 'second' }, 0.8);
  release();
  assert.equal(scene.environment.name, 'second');
  releaseNext();
  assert.equal(scene.environment, original);
});

/**
 * 管理同一 Three.js 场景上的环境反射所有者，支持「临时天光 → 全景反射」的交接。
 * 任意顺序卸载时都恢复仍在使用的上一层，不把已释放的贴图写回场景；资源本身由创建者释放。
 */
const bindings = new WeakMap();

/** 挂上一层环境反射，返回可重复调用的撤销函数；撤销不会覆盖其他组件后来直接设置的环境。 */
export const bindEnvironment = (scene, texture, intensity) => {
  let binding = bindings.get(scene);

  if (!binding) {
    binding = {
      base: { texture: scene.environment, intensity: scene.environmentIntensity },
      entries: [],
    };
    bindings.set(scene, binding);
  }

  const entry = { texture, intensity };
  binding.entries.push(entry);
  scene.environment = texture;
  scene.environmentIntensity = intensity;

  /** 移除这一层；它仍控制场景时，才恢复最近一个尚未撤销的环境。 */
  return () => {
    const index = binding.entries.indexOf(entry);

    if (index < 0) {
      return;
    }

    binding.entries.splice(index, 1);

    if (scene.environment === texture) {
      const previous = binding.entries[binding.entries.length - 1] ?? binding.base;
      scene.environment = previous.texture;
      scene.environmentIntensity = previous.intensity;
    }

    if (binding.entries.length === 0) {
      bindings.delete(scene);
    }
  };
};

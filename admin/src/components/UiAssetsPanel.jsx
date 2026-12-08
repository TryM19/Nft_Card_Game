/**
 * 界面素材：11 个固定槽位（头像、logo、图标、音效等），只能替换或恢复默认，不能增删。
 * 「恢复默认」= 删掉替换记录，游戏改用自己打包的内置资源。
 */
import { useCallback, useEffect, useState } from 'react';

import { request, toForm } from '../api';
import FileField from './FileField';

/** 界面素材面板：列出 11 个固定槽位，每个可以替换文件或恢复默认 */
const UiAssetsPanel = ({ notify }) => {
  const [slots, setSlots] = useState([]);
  const [busy, setBusy] = useState(null);

  // 从资源服务读取全部槽位及当前文件
  const load = useCallback(async () => {
    try {
      setSlots(await request('/api/admin/ui-assets'));
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [notify]);

  // 打开面板时加载一次
  useEffect(() => { load(); }, [load]);

  // 统一处理：标记忙碌 → 发请求 → 刷新列表 → 提示
  const run = async (key, action, message) => {
    setBusy(key);

    try {
      await action();
      await load();
      notify(message);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(null);
    }
  };

  // 选好文件后立即上传，替换这个槽位
  const replace = (slot, file) => file && run(
    slot.key,
    () => request(`/api/admin/ui-assets/${slot.key}`, { method: 'PUT', form: toForm({ file }) }),
    `已替换「${slot.label}」`,
  );

  // 确认后恢复默认：删掉替换记录，游戏改用内置资源
  const reset = (slot) => {
    // eslint-disable-next-line no-alert
    if (!window.confirm(`把「${slot.label}」恢复成游戏内置的默认资源？`)) return;
    run(slot.key, () => request(`/api/admin/ui-assets/${slot.key}`, { method: 'DELETE' }), `「${slot.label}」已恢复默认`);
  };

  return (
    <section className="flex flex-col gap-6">
      <div>
        <h2 className="text-lg font-bold">界面素材</h2>
        <p className="text-sm text-siteWhite mt-1">
          这些位置是游戏代码固定使用的，只能替换或恢复默认。选好文件就会立即上传替换。
        </p>
      </div>

      <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {slots.map((slot) => (
          <li key={slot.key} className="panel p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">{slot.label}</span>
              <code className="text-xs text-siteWhite">{slot.key}</code>
            </div>

            <div className="h-28 flex items-center justify-center bg-black/30 rounded-md">
              {!slot.url && <span className="text-sm text-siteWhite">使用游戏内置默认</span>}
              {slot.url && slot.kind === 'image' && (
                <img src={slot.url} alt={slot.label} className="max-h-24 max-w-full object-contain" />
              )}
              {slot.url && slot.kind === 'audio' && <audio src={slot.url} controls className="w-full px-2" />}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <FileField
                kind={slot.kind}
                file={null}
                onChange={(file) => replace(slot, file)}
                label={busy === slot.key ? '上传中…' : '替换'}
              />
              <button
                type="button"
                className="btn-ghost"
                disabled={!slot.url || busy === slot.key}
                onClick={() => reset(slot)}
              >
                恢复默认
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
};

export default UiAssetsPanel;

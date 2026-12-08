/**
 * 卡牌 / 战场管理：新增、列表、编辑（改名、换图、排序）、启用 / 停用、删除。
 * 两者接口一样，战场多一个 key（withKey）。
 */
import { useCallback, useEffect, useState } from 'react';

import { request, toForm } from '../api';
import FileField from './FileField';

/** 卡牌 / 战场管理面板：resource 决定管哪一种，withKey 为 true 时多一个战场 key 输入框 */
const CollectionPanel = ({ resource, label, hint, aspect, withKey = false, notify }) => {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null); // 正在操作的 id，新增时为 'new'
  const [draft, setDraft] = useState({ name: '', key: '', file: null });
  const [editing, setEditing] = useState(null); // { id, name, sortOrder, file }

  // 从资源服务读取全部记录
  const load = useCallback(async () => {
    try {
      setItems(await request(`/api/admin/${resource}`));
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [resource, notify]);

  // 切换卡牌 / 战场标签时，退出编辑状态并重新加载列表
  useEffect(() => {
    setLoading(true);
    setEditing(null);
    load();
  }, [load]);

  /** 统一处理：标记忙碌 → 发请求 → 刷新列表 → 提示 */
  const run = async (id, action, successMessage) => {
    setBusy(id);

    try {
      await action();
      await load();
      notify(successMessage);
      return true;
    } catch (err) {
      notify(err.message, 'error');
      return false;
    } finally {
      setBusy(null);
    }
  };

  // 提交「新增」表单：名称 + 图片（战场可以带 key），成功后清空表单
  const create = async (event) => {
    event.preventDefault();

    const ok = await run('new', () => request(`/api/admin/${resource}`, {
      method: 'POST',
      form: toForm({
        name: draft.name.trim(),
        key: withKey ? draft.key.trim() || undefined : undefined,
        file: draft.file,
      }),
    }), `已新增${label}「${draft.name.trim()}」`);

    if (ok) setDraft({ name: '', key: '', file: null });
  };

  // 启用 / 停用一条记录
  const toggle = (item) => run(item.id, () => request(`/api/admin/${resource}/${item.id}`, {
    method: 'PATCH',
    form: toForm({ enabled: String(!item.enabled) }),
  }), `${item.enabled ? '已停用' : '已启用'}「${item.name}」`);

  // 保存编辑：名称、排序值，以及可选的新图片
  const saveEdit = async () => {
    const ok = await run(editing.id, () => request(`/api/admin/${resource}/${editing.id}`, {
      method: 'PATCH',
      form: toForm({ name: editing.name.trim(), sortOrder: editing.sortOrder, file: editing.file }),
    }), '已保存修改');

    if (ok) setEditing(null);
  };

  // 确认后删除一条记录
  const remove = (item) => {
    // eslint-disable-next-line no-alert
    if (!window.confirm(`确定删除${label}「${item.name}」吗？删除后不能恢复。`)) return;
    run(item.id, () => request(`/api/admin/${resource}/${item.id}`, { method: 'DELETE' }), `已删除「${item.name}」`);
  };

  const enabledCount = items.filter((item) => item.enabled).length;

  return (
    <section className="flex flex-col gap-6">
      <div>
        <h2 className="text-lg font-bold">{label}管理</h2>
        <p className="text-sm text-siteWhite mt-1">{hint}</p>
        <p className="text-sm text-siteWhite mt-1">
          共 {items.length} 个，启用 {enabledCount} 个。
          {/* 卡牌从 10-25 起游戏已停用，这句只对战场成立 */}
          {resource !== 'cards' && `全部停用时，游戏会改用自己打包的内置${label}。`}
        </p>
      </div>

      <form onSubmit={create} className="panel p-4 flex flex-wrap items-center gap-3">
        <span className="font-semibold">新增{label}</span>
        <input
          className="input w-40"
          placeholder="名称"
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        />
        {withKey && (
          <input
            className="input w-44"
            placeholder="key（可留空自动生成）"
            value={draft.key}
            onChange={(e) => setDraft({ ...draft, key: e.target.value })}
          />
        )}
        <FileField file={draft.file} onChange={(file) => setDraft({ ...draft, file })} />
        <button type="submit" className="btn-primary" disabled={busy === 'new' || !draft.name.trim() || !draft.file}>
          {busy === 'new' ? '上传中…' : '新增'}
        </button>
      </form>

      {loading && <p className="text-siteWhite">加载中…</p>}

      <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        {items.map((item) => {
          const isEditing = editing?.id === item.id;

          return (
            <li key={item.id} className={`panel p-3 flex flex-col gap-2 ${item.enabled ? '' : 'opacity-60'}`}>
              <img
                src={item.image}
                alt={item.name}
                loading="lazy"
                className={`w-full ${aspect} object-contain bg-black/30 rounded-md`}
              />

              {isEditing ? (
                <div className="flex flex-col gap-2">
                  <input
                    className="input"
                    value={editing.name}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    aria-label="名称"
                  />
                  <label className="text-xs text-siteWhite flex items-center gap-2">
                    排序
                    <input
                      type="number"
                      className="input w-20"
                      value={editing.sortOrder}
                      onChange={(e) => setEditing({ ...editing, sortOrder: e.target.value })}
                    />
                  </label>
                  <FileField file={editing.file} onChange={(file) => setEditing({ ...editing, file })} label="换图" />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={busy === item.id || !editing.name.trim()}
                      onClick={saveEdit}
                    >
                      保存
                    </button>
                    <button type="button" className="btn-ghost" onClick={() => setEditing(null)}>取消</button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold truncate" title={item.name}>{item.name}</span>
                    <span className={`text-xs px-2 py-0.5 rounded-full shrink-0 ${item.enabled ? 'bg-emerald-600/70' : 'bg-white/10'}`}>
                      {item.enabled ? '启用' : '停用'}
                    </span>
                  </div>
                  {withKey && <code className="text-xs text-siteWhite truncate">{item.key}</code>}
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => setEditing({
                        id: item.id,
                        name: item.name,
                        sortOrder: item.sortOrder,
                        file: null,
                      })}
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      disabled={busy === item.id}
                      onClick={() => toggle(item)}
                    >
                      {item.enabled ? '停用' : '启用'}
                    </button>
                    <button
                      type="button"
                      className="btn-danger"
                      disabled={busy === item.id}
                      onClick={() => remove(item)}
                    >
                      删除
                    </button>
                  </div>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
};

export default CollectionPanel;

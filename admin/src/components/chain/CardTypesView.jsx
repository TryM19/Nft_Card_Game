/**
 * 资源库「卡牌」标签（10-25）：只读显示链上的全部卡种（卡面、名称、属性、原生值、技能、已发行 / 上限、两个开关的状态）。
 * 直接读链，不需要钱包；创建卡种和切换开关在「链上卡牌」页。
 * 每个卡种可以传一张游戏用的替换卡面。移除后，游戏优先使用该卡种的内置插画，其余卡种使用链上卡面。
 */
import { useCallback, useEffect, useState } from 'react';

import { request, toForm } from '../../api';
import { useCardsData } from '../../chain/useCardsData';
import FileField from '../FileField';
import CardFace from './CardFace';
import CardTypeStats from './CardTypeStats';

/** 一个卡种的替换卡面：有就显示缩略图和「换一张」「删掉替换」，没有就是「传替换卡面」 */
const CardFaceOverride = ({ card, face, busy, onReplace, onRemove }) => (
  <div className="space-y-1 border-t border-white/10 pt-2">
    <p className="text-xs text-siteWhite">
      {face ? '游戏正在使用下方的替换卡面' : '游戏正在使用默认卡面'}
    </p>
    {face && <img src={face.url} alt={`${card.name}的替换卡面`} className="w-16 aspect-[260/335] object-cover rounded" />}
    <div className="flex flex-wrap items-center gap-2">
      <FileField
        file={null}
        onChange={(file) => onReplace(card, file)}
        label={busy ? '处理中…' : face ? '换一张' : '传替换卡面'}
      />
      {face && (
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => onRemove(card)}>
          删掉替换
        </button>
      )}
    </div>
  </div>
);

/** 链上卡种列表（只读）和每个卡种的替换卡面。notify(消息, 'error') 弹提示 */
const CardTypesView = ({ notify }) => {
  const { data, loading, error, refresh } = useCardsData();
  const [faces, setFaces] = useState({}); // 卡种编号 → { cardId, url, updatedAt }
  const [busy, setBusy] = useState(null); // 正在上传 / 删除的卡种编号

  // 从资源服务读全部替换卡面
  const loadFaces = useCallback(async () => {
    try {
      const list = await request('/api/admin/card-faces');
      setFaces(Object.fromEntries(list.map((face) => [face.cardId, face])));
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [notify]);

  // 打开页面时读一次
  useEffect(() => {
    loadFaces();
  }, [loadFaces]);

  // 刷新：重新读链和替换卡面
  const refreshAll = () => {
    refresh();
    loadFaces();
  };

  // 统一处理：标记忙碌 → 发请求 → 重新读替换卡面 → 提示
  const run = async (cardId, action, message) => {
    setBusy(cardId);

    try {
      await action();
      await loadFaces();
      notify(message);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(null);
    }
  };

  // 选好图片就上传：给这个卡种传 / 换替换卡面
  const replace = (card, file) => file && run(
    card.id,
    () => request(`/api/admin/card-faces/${card.id}`, { method: 'PUT', form: toForm({ file }) }),
    `已给「${card.name}」换上替换卡面`,
  );

  // 确认后移除替换记录，游戏恢复这个卡种的默认卡面。
  const remove = (card) => {
    // eslint-disable-next-line no-alert
    if (!window.confirm(`删掉「${card.name}」的替换卡面？游戏将恢复默认卡面。`)) return;
    run(card.id, () => request(`/api/admin/card-faces/${card.id}`, { method: 'DELETE' }), `「${card.name}」已恢复默认卡面`);
  };

  return (
    <section className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-siteWhite">
          这里是管理员在链上创建的卡种（只读）。创建卡种、停止铸造、禁止上场请到「链上卡牌」页。
          上图显示链上原图。六张基础卡在游戏中默认使用内置插画，其他卡种默认使用链上原图。上传替换卡面（PNG / JPG / WebP / GIF）后，游戏优先显示替换图。
        </p>
        <button type="button" className="btn-ghost" disabled={loading} onClick={refreshAll}>
          {loading ? '读取中…' : '刷新'}
        </button>
      </div>

      {error && <p className="panel p-4 text-red-400">{error}（检查本机节点是否在运行：docker start avago）</p>}
      {!data && !error && <p className="text-siteWhite">正在读链…</p>}

      {data && (data.cardTypes.length === 0 ? <p className="text-siteWhite">链上还没有卡种。</p> : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {data.cardTypes.map((card) => (
            <article key={card.id} className="panel p-2 space-y-2">
              <CardFace metadataCID={card.metadataCID} alt={card.name} />
              <div className="space-y-1">
                <h3 className="font-semibold">#{card.id} {card.name}</h3>
                <CardTypeStats card={card} data={data} />
                <p className="text-xs">
                  <span className={card.mintable ? '' : 'text-red-400'}>{card.mintable ? '可铸造' : '已停止铸造'}</span>
                  {' · '}
                  <span className={card.playable ? '' : 'text-red-400'}>{card.playable ? '可上场' : '已禁止上场'}</span>
                </p>
                <p className="text-xs font-mono text-siteWhite break-all" title="元数据 CID">{card.metadataCID}</p>
              </div>
              <CardFaceOverride
                card={card}
                face={faces[card.id]}
                busy={busy === card.id}
                onReplace={replace}
                onRemove={remove}
              />
            </article>
          ))}
        </div>
      ))}
    </section>
  );
};

export default CardTypesView;

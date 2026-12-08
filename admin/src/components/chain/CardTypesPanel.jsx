/**
 * 卡种（链改造阶段 D）：列表（卡面、名称、属性、原生值、技能、已发行 / 上限、两个开关）+ 创建卡种。
 * 卡种不能改、不能删，只能停止铸造（mintable）或禁止上场（playable），两个开关都可以再打开。
 */
import { useState } from 'react';

import CardFace from './CardFace';
import CardTypeStats from './CardTypeStats';
import CreateCardTypeForm from './CreateCardTypeForm';

/** 卡种面板 */
const CardTypesPanel = ({ data, canWrite, tx, notify }) => {
  const [creating, setCreating] = useState(false);

  return (
    <section className="panel p-4 text-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold text-base">卡种（{data.cardTypes.length}）</h2>
        <button type="button" className={creating ? 'btn-ghost' : 'btn-primary'} onClick={() => setCreating((v) => !v)}>
          {creating ? '收起' : '创建卡种'}
        </button>
      </div>

      {creating && (
        <div className="border border-white/10 rounded-lg p-3">
          <CreateCardTypeForm
            data={data}
            canWrite={canWrite}
            tx={tx}
            notify={notify}
            onCreated={() => setCreating(false)}
          />
        </div>
      )}

      {data.cardTypes.length === 0 ? <p className="text-siteWhite">还没有卡种。</p> : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {data.cardTypes.map((card) => (
            <article key={card.id} className="bg-black/20 rounded-lg p-2 space-y-2">
              <CardFace metadataCID={card.metadataCID} alt={card.name} />
              <div className="space-y-1">
                <h3 className="font-semibold">#{card.id} {card.name}</h3>
                <CardTypeStats card={card} data={data} />
                <p className="text-xs font-mono text-siteWhite break-all" title="元数据 CID">{card.metadataCID}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={card.mintable ? 'btn-ghost' : 'btn-danger'}
                  disabled={!canWrite || !!tx.pending}
                  title={card.mintable ? '点击停止铸造（已发出的卡不受影响）' : '点击恢复铸造'}
                  onClick={() => tx.run(
                    `mintable-${card.id}`,
                    'setMintable',
                    [BigInt(card.id), !card.mintable],
                    card.mintable ? `「${card.name}」已停止铸造` : `「${card.name}」已恢复铸造`,
                  )}
                >
                  {tx.pending === `mintable-${card.id}` ? '处理中…' : card.mintable ? '可铸造' : '已停止铸造'}
                </button>
                <button
                  type="button"
                  className={card.playable ? 'btn-ghost' : 'btn-danger'}
                  disabled={!canWrite || !!tx.pending}
                  title={card.playable ? '点击禁止上场' : '点击恢复上场'}
                  onClick={() => tx.run(
                    `playable-${card.id}`,
                    'setPlayable',
                    [BigInt(card.id), !card.playable],
                    card.playable ? `「${card.name}」已禁止上场` : `「${card.name}」已恢复上场`,
                  )}
                >
                  {tx.pending === `playable-${card.id}` ? '处理中…' : card.playable ? '可上场' : '已禁止上场'}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};

export default CardTypesPanel;

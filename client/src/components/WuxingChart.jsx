/**
 * 五行相生相克小图（五行玩法第 3 步，11-02）：按这局的规则配置（开局时的版本）画：
 *   - 相生（前一个属性的牌能给后一个当辅助）、相克（进攻的牌打被克的防御牌）各一组箭头
 *   - 五行齐全时按相生的顺序排成五边形（木在最上，顺时针木火土金水），相生是五条边、相克是五角星；
 *     属性不是这五个时按编号均匀排一圈
 * 只在规则合约 v2 的对局显示（v1 没有这两张表）。
 * 11-10（UI 重构 3.2，docs/UI重构-进度.md）：画法改成和战场中间的五行阵一样——一块浅色的玉盘上，
 *   相生是金线、相克是墨线（原来是绿色实线、红色虚线），五个点是场景五行颜色的小圆牌；旁边的说明跟着改成「金线」「墨线」。
 *   外面换成黑漆金线板，放在左边「五行」挂牌打开的那一页里（原来是出牌面板下面一块能点标题收起的黑底，现在收放交给挂牌）。
 *   颜色从 SceneContext 拿这局的场景。
 */
import React, { useContext } from 'react';

import { elementTone, SceneContext } from './battle/hud/theme';
import { timesText } from '../chain/wuxing';

const PENTAGON = ['木', '火', '土', '金', '水']; // 相生的顺序：木生火、火生土、土生金、金生水、水生木
const CENTER = 105; // 图的中心（viewBox 210 × 210）
const RADIUS = 70; // 节点排成的圈的半径
const NODE = 18; // 节点圆的半径

/** 节点的位置：{ 属性编号: { x, y, name } }。五行齐全时按相生顺序排成五边形（木在最上），不然按编号均匀排一圈 */
const layoutOf = (ids, names) => {
  const pentagon = PENTAGON.map((name) => ids.find((id) => names[id] === name));
  const order = pentagon.every(Boolean) && ids.length === 5 ? pentagon : [...ids].sort((a, b) => a - b);

  return Object.fromEntries(order.map((id, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / order.length;

    return [
      id,
      { x: CENTER + RADIUS * Math.cos(angle), y: CENTER + RADIUS * Math.sin(angle), name: names[id] ?? `#${id}` },
    ];
  }));
};

/** 从 from 到 to 的一条线，两头各缩进 gap（箭头不压在节点的字上） */
const segment = (from, to, gap) => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  return { x1: from.x + ux * gap, y1: from.y + uy * gap, x2: to.x - ux * gap, y2: to.y - uy * gap };
};

/** 表的键「a-b」→ [a, b]（属性编号） */
const pairOf = (key) => key.split('-').map(Number);

/** config：这局的规则配置（要有 counter、generation 两张表）；catalog：属性编号 → 名字在 catalog.elements */
const WuxingChart = ({ config, catalog }) => {
  const scene = useContext(SceneContext);
  const generation = Object.entries(config?.generation ?? {});
  const counter = Object.entries(config?.counter ?? {});
  if (!generation.length && !counter.length) return null;

  const ids = [...new Set([...generation, ...counter].flatMap(([key]) => pairOf(key)))];
  const nodes = layoutOf(ids, catalog.elements);
  const perPoint = generation[0]?.[1];
  const firstCounter = counter[0]?.[1];
  const { gold, ink } = scene.colors;

  return (
    <section className="hud-board hud-wuxing" aria-label="五行相生相克">
      <header className="hud-board__head">
        <h2 className="hud-board__title">五行相生相克</h2>
      </header>

      <div className="hud-wuxing__body">
        <svg viewBox="0 0 210 210" className="hud-wuxing__chart" role="img" aria-label="五行相生相克图">
          <defs>
            <marker
              id="wuxing-arrow-gold"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M0,0 L10,5 L0,10 z" fill={gold} />
            </marker>
            <marker
              id="wuxing-arrow-ink"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M0,0 L10,5 L0,10 z" fill={ink} />
            </marker>
          </defs>

          {/* 玉盘：浅色的底，外面一圈金线，和战场上的阵一样 */}
          <circle className="hud-wuxing__plate" cx={CENTER} cy={CENTER} r="102" />
          <circle cx={CENTER} cy={CENTER} r="98" fill="none" stroke={gold} strokeWidth="1.2" />

          {/* 相克：墨线 */}
          {counter.map(([key]) => {
            const [a, b] = pairOf(key);

            return (
              <line
                key={`c-${key}`}
                {...segment(nodes[a], nodes[b], NODE + 4)}
                stroke={ink}
                strokeWidth="1.8"
                markerEnd="url(#wuxing-arrow-ink)"
              />
            );
          })}

          {/* 相生：金线 */}
          {generation.map(([key]) => {
            const [a, b] = pairOf(key);

            return (
              <line
                key={`g-${key}`}
                {...segment(nodes[a], nodes[b], NODE + 4)}
                stroke={gold}
                strokeWidth="3"
                markerEnd="url(#wuxing-arrow-gold)"
              />
            );
          })}

          {/* 属性节点：场景五行颜色的小圆牌，外面一圈金线 */}
          {Object.entries(nodes).map(([id, node]) => {
            const tone = elementTone(scene, node.name);

            return (
              <g key={id}>
                <circle cx={node.x} cy={node.y} r={NODE} fill={tone.fill} stroke={gold} strokeWidth="2" />
                <text className="hud-wuxing__node" x={node.x} y={node.y + 7} textAnchor="middle" fill={tone.ink}>
                  {node.name}
                </text>
              </g>
            );
          })}
        </svg>

        <div className="hud-wuxing__legend">
          {perPoint !== undefined && (
            <p>
              <span className="hud-wuxing__key hud-wuxing__key--gold">金线：相生</span>
              。前一个能给后一个当辅助，辅助每分 1 点，主牌倍率 +{timesText(perPoint)}
            </p>
          )}
          {firstCounter && (
            <p>
              <span className="hud-wuxing__key hud-wuxing__key--ink">墨线：相克</span>
              。进攻的牌打被克的防御牌：攻击 ×{timesText(100 + firstCounter.attackBonus)}
              ，那张牌防御 ×{timesText(100 - firstCounter.defenseCut)}
            </p>
          )}
        </div>
      </div>
    </section>
  );
};

export default WuxingChart;

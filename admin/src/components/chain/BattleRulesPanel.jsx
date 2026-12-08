/**
 * 对战规则（对战改造第 3 步）：规则合约里管理员可改的三张表——出牌加成、技能效果、技能组合。
 * 五行玩法第 2 步（11-02）起，规则合约是 v2 时再多四个标签页：规则设置、克制表、相生表、属性组合。
 * 每次保存都是一笔交易，配置版本 +1；只影响之后开局的对局（用户 10-26 定）。
 */
import { useState } from 'react';

import { rulesContractAt } from '../../chain/config';
import { describeEffect, effectProblem, normalizeEffect } from '../../chain/effects';
import EffectsEditor from './EffectsEditor';

const TABS = [
  { id: 'bonus', label: '出牌加成', minVersion: 1 },
  { id: 'skills', label: '技能效果', minVersion: 1 },
  { id: 'combos', label: '技能组合', minVersion: 1 },
  { id: 'settings', label: '规则设置', minVersion: 2 },
  { id: 'counters', label: '克制表', minVersion: 2 },
  { id: 'generations', label: '相生表', minVersion: 2 },
  { id: 'elementCombos', label: '属性组合', minVersion: 2 },
];

const BONUS_FIELDS = [
  ['hp', 'HP'],
  ['mana', 'Mana'],
  ['attack', '攻击'],
  ['defense', '防御'],
];

const INT32_MIN = -2_147_483_648;
const INT32_MAX = 2_147_483_647;

// 克制表、相生表（规则合约 v2，用户 11-02 定的五行）：「按五行填」按属性名找编号
const COUNTER_TABLE = {
  method: 'setCounters',
  relation: '克',
  preset: [['木', '土'], ['土', '水'], ['水', '火'], ['火', '金'], ['金', '木']],
  fields: [
    { key: 'attackBonus', label: '攻击加成 %', max: 900, preset: 20 },
    { key: 'defenseCut', label: '防御减弱 %', max: 100, preset: 15 },
  ],
  note: '前一个属性的牌进攻、后一个属性的牌防御时：进攻的牌攻击加成，被克制的那张防御牌防御减弱（只减那一张，几张牌克制它也只减一次）。两个都填 0 = 删掉这一对。',
};

// 相生表的配置（和克制表共用 PairTableTab）
const GENERATION_TABLE = {
  method: 'setGenerations',
  relation: '生',
  preset: [['木', '火'], ['火', '土'], ['土', '金'], ['金', '水'], ['水', '木']],
  fields: [{ key: 'perPoint', label: '每点加成 %', max: 10, preset: 10 }],
  note: '前一个属性的牌能当后一个属性的牌的辅助；辅助每分 1 点，主牌的增益倍率加这么多（10 = 每点 0.1）。最多 10，只能往小调（用户定：倍率不超过 2 倍 / 2.3 倍）。填 0 = 删掉这一对。',
};

/** 是不是 int32 范围内的整数（输入框里的字符串也行） */
const isInt32 = (value) => (
  value !== '' && Number.isInteger(Number(value)) && Number(value) >= INT32_MIN && Number(value) <= INT32_MAX
);

/** 是不是 min ~ max 之间的整数（输入框里的字符串也行） */
const isIntBetween = (value, min, max) => (
  value !== '' && Number.isInteger(Number(value)) && Number(value) >= min && Number(value) <= max
);

/** 一组效果的说明，没有就写「没有效果」 */
const EffectsText = ({ effects }) => (
  <span className="text-siteWhite">{effects.length === 0 ? '没有效果' : effects.map(describeEffect).join('；')}</span>
);

/** 出牌加成的一行：一个卡种的 HP / Mana / 攻击 / 防御加成，改了才能保存 */
const BonusRow = ({ card, bonus, rules, canWrite, tx }) => {
  const [draft, setDraft] = useState(
    () => Object.fromEntries(BONUS_FIELDS.map(([field]) => [field, String(bonus[field])])),
  );

  const changed = BONUS_FIELDS.some(([field]) => draft[field] !== String(bonus[field]));
  const valid = BONUS_FIELDS.every(([field]) => isInt32(draft[field]));
  const key = `bonus-${card.id}`;

  // 保存这一行
  const save = () => tx.run(
    key,
    'setCardBonus',
    [BigInt(card.id), Object.fromEntries(BONUS_FIELDS.map(([field]) => [field, Number(draft[field])]))],
    `「${card.name}」的出牌加成已保存`,
    rules,
  );

  return (
    <tr className="border-t border-white/5">
      <td className="py-1.5 pr-3">#{card.id} {card.name}</td>
      {BONUS_FIELDS.map(([field]) => (
        <td key={field} className="py-1.5 pr-2">
          <input
            className="input w-20 py-1"
            type="number"
            value={draft[field]}
            onChange={(e) => setDraft({ ...draft, [field]: e.target.value })}
          />
        </td>
      ))}
      <td className="py-1.5">
        <button
          type="button"
          className="btn-ghost py-1"
          disabled={!canWrite || !changed || !valid || !!tx.pending}
          onClick={save}
        >
          {tx.pending === key ? '处理中…' : '保存'}
        </button>
      </td>
    </tr>
  );
};

/** 技能效果的一行：显示现在的效果，点「修改」展开编辑器 */
const SkillEffectsRow = ({ skill, effects, rulesVersion, rules, canWrite, tx }) => {
  const [draft, setDraft] = useState(null); // null = 没在编辑
  const key = `skill-${skill.id}`;
  const valid = draft && draft.every((effect) => !effectProblem(effect));

  // 保存编辑器里的效果，成功后收起
  const save = async () => {
    const ok = await tx.run(
      key,
      'setSkillEffects',
      [skill.id, draft.map(normalizeEffect)],
      `技能「${skill.name}」的效果已保存`,
      rules,
    );

    if (ok) setDraft(null);
  };

  return (
    <li className="border-t border-white/5 py-2 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">#{skill.id} {skill.name}</span>
        <EffectsText effects={effects} />
        <button
          type="button"
          className="btn-ghost py-1 ml-auto"
          onClick={() => setDraft(draft ? null : effects.map((effect) => ({ ...effect })))}
        >
          {draft ? '取消' : '修改'}
        </button>
      </div>
      {draft && (
        <div className="pl-4 space-y-2">
          <EffectsEditor effects={draft} onChange={setDraft} rulesVersion={rulesVersion} />
          <button
            type="button"
            className="btn-primary py-1"
            disabled={!canWrite || !valid || !!tx.pending}
            onClick={save}
          >
            {tx.pending === key ? '处理中…' : '保存效果'}
          </button>
        </div>
      )}
    </li>
  );
};

/**
 * 组合（技能组合、属性组合共用）：已配置的组合列表（可以修改、清空）+ 新增。
 *   items：能选的技能或属性 [{ id, name }]；combos：已配置的 [{ a, b, effects }]（a < b）；
 *   method：合约函数（setComboEffects / setElementComboEffects）；noun：「技能」或「属性」；note：说明
 */
const CombosTab = ({ items, combos, method, noun, note, rulesVersion, rules, canWrite, tx }) => {
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [draft, setDraft] = useState([]);
  const nameOf = (id) => items.find((item) => item.id === id)?.name ?? `#${id}`;
  const a = Number(first);
  const b = Number(second);
  const exists = combos.some((combo) => combo.a === Math.min(a, b) && combo.b === Math.max(a, b));
  const valid = a && b && a !== b && draft.length > 0 && draft.every((effect) => !effectProblem(effect));

  // 保存一个组合（新增或覆盖），成功后清空表单
  const save = async () => {
    const ok = await tx.run(
      `${method}-new`,
      method,
      [a, b, draft.map(normalizeEffect)],
      `${noun}组合「${nameOf(a)} + ${nameOf(b)}」已保存`,
      rules,
    );

    if (ok) {
      setFirst('');
      setSecond('');
      setDraft([]);
    }
  };

  // 修改已有组合：把它填进下面的表单
  const edit = (combo) => {
    setFirst(String(combo.a));
    setSecond(String(combo.b));
    setDraft(combo.effects.map((effect) => ({ ...effect })));
  };

  // 清空一个组合的效果（合约里没有删除，清空就等于取消）
  const clear = (combo) => tx.run(
    `${method}-${combo.a}-${combo.b}`,
    method,
    [combo.a, combo.b, []],
    `${noun}组合「${nameOf(combo.a)} + ${nameOf(combo.b)}」已清空`,
    rules,
  );

  return (
    <div className="space-y-4">
      <p className="text-xs text-siteWhite">{note}</p>
      {combos.length === 0 ? <p className="text-siteWhite">还没有配置组合。</p> : (
        <ul>
          {combos.map((combo) => (
            <li
              key={`${combo.a}-${combo.b}`}
              className="border-t border-white/5 py-2 flex flex-wrap items-center gap-2"
            >
              <span className="font-semibold">{nameOf(combo.a)} + {nameOf(combo.b)}</span>
              <EffectsText effects={combo.effects} />
              <span className="ml-auto flex gap-2">
                <button type="button" className="btn-ghost py-1" onClick={() => edit(combo)}>修改</button>
                <button
                  type="button"
                  className="btn-ghost py-1"
                  disabled={!canWrite || combo.effects.length === 0 || !!tx.pending}
                  onClick={() => clear(combo)}
                >
                  {tx.pending === `${method}-${combo.a}-${combo.b}` ? '处理中…' : '清空'}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="border border-white/10 rounded-lg p-3 space-y-2">
        <h3 className="font-semibold">新增 / 修改组合</h3>
        <div className="flex flex-wrap items-center gap-2">
          {[[first, setFirst], [second, setSecond]].map(([value, setValue], index) => (
            <select key={index} className="input" value={value} onChange={(e) => setValue(e.target.value)}>
              <option value="">选择{noun} {index === 0 ? 'A' : 'B'}</option>
              {items.map((item) => <option key={item.id} value={item.id}>#{item.id} {item.name}</option>)}
            </select>
          ))}
          {a !== 0 && a === b && <span className="text-xs text-amber-400">两个{noun}不能是同一个</span>}
          {exists && <span className="text-xs text-amber-400">这个组合已经有了，保存会覆盖</span>}
        </div>
        <EffectsEditor effects={draft} onChange={setDraft} rulesVersion={rulesVersion} />
        <button
          type="button"
          className="btn-primary py-1"
          disabled={!canWrite || !valid || !!tx.pending}
          onClick={save}
        >
          {tx.pending === `${method}-new` ? '处理中…' : '保存组合'}
        </button>
      </div>
    </div>
  );
};

/** 规则设置（规则合约 v2）：开局 HP、一张辅助最多分几点、两张辅助合计最多几点，三个一起保存 */
const SettingsTab = ({ settings, rules, canWrite, tx }) => {
  const [draft, setDraft] = useState({
    startHp: String(settings.startHp),
    supportMax: String(settings.supportMax),
    supportTotalMax: String(settings.supportTotalMax),
  });

  const supportMax = Number(draft.supportMax);
  const changed = Object.keys(draft).some((field) => draft[field] !== String(settings[field]));

  // 和合约一样的检查，返回第一个问题（没问题是空字符串）
  const problemOf = () => {
    if (!isIntBetween(draft.startHp, 1, 10_000)) return '开局 HP 要是 1 ~ 10000 的整数';
    if (!isIntBetween(draft.supportMax, 1, 10)) return '一张辅助最多分的点数要是 1 ~ 10（只能往小调）';
    if (!isIntBetween(draft.supportTotalMax, supportMax, 13)) return `两张辅助合计的上限要在 ${supportMax} ~ 13 之间（只能往小调）`;
    return '';
  };

  const problem = problemOf();

  // 保存三个设置
  const save = () => tx.run(
    'settings',
    'setSettings',
    [{ startHp: Number(draft.startHp), supportMax, supportTotalMax: Number(draft.supportTotalMax) }],
    '规则设置已保存',
    rules,
  );

  const inputs = [
    ['startHp', '开局 HP', '双方开局的 HP（整数）'],
    ['supportMax', '一张辅助最多分', '点（最多 10，倍率最高 2 倍）'],
    ['supportTotalMax', '两张辅助合计最多', '点（最多 13，倍率最高 2.3 倍）'],
  ];

  return (
    <div className="space-y-3">
      <p className="text-xs text-siteWhite">用户 11-02 定：开局 HP 后台可改；辅助的上限只能往小调。改了只影响之后开局的对局。</p>
      {inputs.map(([field, label, hint]) => (
        <label key={field} className="flex flex-wrap items-center gap-2">
          <span className="w-32">{label}</span>
          <input
            className="input w-24 py-1"
            type="number"
            value={draft[field]}
            onChange={(e) => setDraft({ ...draft, [field]: e.target.value })}
          />
          <span className="text-xs text-siteWhite">{hint}</span>
        </label>
      ))}
      {problem && <p className="text-xs text-amber-400">{problem}</p>}
      <button
        type="button"
        className="btn-primary py-1"
        disabled={!canWrite || !changed || !!problem || !!tx.pending}
        onClick={save}
      >
        {tx.pending === 'settings' ? '处理中…' : '保存设置'}
      </button>
    </div>
  );
};

/**
 * 克制表 / 相生表（规则合约 v2，共用）：一行是一对属性（有先后），可以改数值、删掉（数值都填 0）、加新的一对，
 * 「按五行填」把五行的 5 对按默认值填进来；「保存修改」把改过的行用一笔交易发出去（配置版本只加 1）。
 *   table：COUNTER_TABLE / GENERATION_TABLE；rows：链上现在有值的行 [{ a, b, values }]；elements：[{ id, name }]
 */
const PairTableTab = ({ table, rows, elements, rules, canWrite, tx }) => {
  const [drafts, setDrafts] = useState(() => rows.map((row) => ({ a: row.a, b: row.b, values: { ...row.values } })));
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const nameOf = (id) => elements.find((element) => element.id === id)?.name ?? `#${id}`;
  const presetValues = Object.fromEntries(table.fields.map((field) => [field.key, field.preset]));
  const a = Number(first);
  const b = Number(second);

  // 改第 index 行的某个数值
  const update = (index, key, value) => (
    setDrafts(drafts.map((row, i) => (i === index ? { ...row, values: { ...row.values, [key]: value } } : row)))
  );

  // 把 (a, b) 设成 values：已经有这一行就改，没有就加在最后
  const withRow = (list, rowA, rowB, values) => (list.some((row) => row.a === rowA && row.b === rowB)
    ? list.map((row) => (row.a === rowA && row.b === rowB ? { ...row, values: { ...values } } : row))
    : [...list, { a: rowA, b: rowB, values: { ...values } }]);

  // 按五行填：五个属性都在才能填，五对都设成默认值（别的行不动）
  const presetIds = table.preset.map(([nameA, nameB]) => [
    elements.find((element) => element.name === nameA)?.id,
    elements.find((element) => element.name === nameB)?.id,
  ]);

  const presetReady = presetIds.every(([idA, idB]) => idA && idB);

  const fillPreset = () => (
    setDrafts(presetIds.reduce((list, [idA, idB]) => withRow(list, idA, idB, presetValues), drafts))
  );

  // 和链上比，改过的行（新加的、数值变了的、删掉的）
  const original = (row) => rows.find((item) => item.a === row.a && item.b === row.b);

  const changes = drafts.filter((row) => {
    const before = original(row);
    return table.fields.some((field) => Number(row.values[field.key]) !== (before ? before.values[field.key] : 0));
  });

  const valid = drafts.every((row) => table.fields.every((field) => isIntBetween(row.values[field.key], 0, field.max)));

  // 保存全部改动（一笔交易）
  const save = () => tx.run(
    table.method,
    table.method,
    [
      changes.map(
        (row) => table.toEntry(
          row.a,
          row.b,
          Object.fromEntries(table.fields.map((field) => [field.key, Number(row.values[field.key])])),
        ),
      ),
    ],
    `${table.relation === '克' ? '克制表' : '相生表'}已保存（改了 ${changes.length} 行）`,
    rules,
  );

  return (
    <div className="space-y-3">
      <p className="text-xs text-siteWhite">{table.note}</p>
      {drafts.length === 0 ? <p className="text-siteWhite">表是空的。</p> : (
        <table className="text-left">
          <thead className="text-siteWhite">
            <tr>
              <th className="py-1 pr-4 font-normal">属性</th>
              {table.fields.map((field) => <th key={field.key} className="py-1 pr-2 font-normal">{field.label}</th>)}
              <th />
            </tr>
          </thead>
          <tbody>
            {drafts.map((row, index) => (
              <tr key={`${row.a}-${row.b}`} className="border-t border-white/5">
                <td className="py-1.5 pr-4 font-semibold">{nameOf(row.a)} {table.relation} {nameOf(row.b)}</td>
                {table.fields.map((field) => (
                  <td key={field.key} className="py-1.5 pr-2">
                    <input
                      className="input w-20 py-1"
                      type="number"
                      min="0"
                      max={field.max}
                      value={row.values[field.key]}
                      onChange={(e) => update(index, field.key, e.target.value)}
                    />
                  </td>
                ))}
                <td className="py-1.5">
                  <button
                    type="button"
                    className="btn-ghost py-1"
                    onClick={() => setDrafts(
                      withRow(drafts, row.a, row.b, Object.fromEntries(table.fields.map((field) => [field.key, '0']))),
                    )}
                  >
                    删掉
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {[[first, setFirst], [second, setSecond]].map(([value, setValue], index) => (
          <select key={index} className="input py-1" value={value} onChange={(e) => setValue(e.target.value)}>
            <option value="">{index === 0 ? '前一个属性' : '后一个属性'}</option>
            {elements.map(
              (element) => <option key={element.id} value={element.id}>#{element.id} {element.name}</option>,
            )}
          </select>
        ))}
        <button
          type="button"
          className="btn-ghost py-1"
          disabled={!a || !b || a === b}
          onClick={() => setDrafts(withRow(drafts, a, b, presetValues))}
        >
          加这一对
        </button>
        <button type="button" className="btn-ghost py-1" disabled={!presetReady} onClick={fillPreset}>
          按五行填
        </button>
        {!presetReady && <span className="text-xs text-amber-400">卡牌合约里还没有金、木、水、火、土五个属性</span>}
      </div>

      {!valid && (
        <p className="text-xs text-amber-400">
          每格要是 0 ~ 上限之间的整数（{table.fields.map((field) => `${field.label}最多 ${field.max}`).join('，')}）
        </p>
      )}
      <button
        type="button"
        className="btn-primary py-1"
        disabled={!canWrite || !valid || changes.length === 0 || !!tx.pending}
        onClick={save}
      >
        {tx.pending === table.method ? '处理中…' : `保存修改（${changes.length} 行）`}
      </button>
    </div>
  );
};

/** 对战规则面板：v1 三个标签页，规则合约是 v2 时七个 */
const BattleRulesPanel = ({ data, canWrite, tx }) => {
  const [tab, setTab] = useState('bonus');

  if (!data.rules) {
    return (
      <section className="panel p-4 text-sm">
        <h2 className="font-semibold text-base">对战规则</h2>
        <p className="text-siteWhite mt-2">还没有规则合约（先在「对战设置」里登记对战合约、设置规则合约）。</p>
      </section>
    );
  }

  const rules = rulesContractAt(data.rules.address);
  const version = data.rules.version;
  const tabs = TABS.filter((item) => item.minVersion <= version);
  // 链上的表变了（保存成功后重新读）就重置表单；每个标签页的 key 要加上自己的名字，
  // 不然克制表、相生表共用 PairTableTab，切换标签页时 React 会把上一页的表单状态带过来
  const tableKey = `${data.rules.configVersion}-${data.elements.length}`;

  return (
    <section className="panel p-4 text-sm space-y-4">
      <div>
        <h2 className="font-semibold text-base">对战规则（规则合约 v{version}）</h2>
        <p className="text-xs text-siteWhite mt-1">每次保存是一笔交易、配置版本 +1；只影响之后开局的对局，进行中的对局按开局时的版本算。</p>
      </div>
      <nav className="flex flex-wrap gap-1 border-b border-white/10">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3 py-1.5 font-semibold border-b-2 ${tab === item.id ? 'border-siteViolet text-white' : 'border-transparent text-siteWhite hover:text-white'}`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {tab === 'bonus' && (
        data.cardTypes.length === 0 ? <p className="text-siteWhite">还没有卡种。</p> : (
          <div className="space-y-2">
            <p className="text-xs text-siteWhite">每次出这张牌都加（可以填负数）；被重伤时 HP 的增加不生效。</p>
            <div className="overflow-x-auto">
              <table className="text-left">
                <thead className="text-siteWhite">
                  <tr>
                    <th className="py-1 pr-3 font-normal">卡种</th>
                    {BONUS_FIELDS.map(
                      ([field, label]) => <th key={field} className="py-1 pr-2 font-normal">{label}</th>,
                    )}
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.cardTypes.map((card) => (
                    <BonusRow
                      key={`${card.id}-${data.rules.configVersion}`}
                      card={card}
                      bonus={data.rules.bonuses[card.id]}
                      rules={rules}
                      canWrite={canWrite}
                      tx={tx}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {tab === 'skills' && (
        data.skills.length === 0 ? <p className="text-siteWhite">还没有技能。</p> : (
          <div className="space-y-2">
            <p className="text-xs text-siteWhite">技能用几次就生效几次；技能的使用次数、Mana 消耗、回 Mana 点数是卡种上写死的，这里只配效果。</p>
            <ul>
              {data.skills.map((skill) => (
                <SkillEffectsRow
                  key={`${skill.id}-${data.rules.configVersion}`}
                  skill={skill}
                  effects={data.rules.skillEffects[skill.id]}
                  rulesVersion={version}
                  rules={rules}
                  canWrite={canWrite}
                  tx={tx}
                />
              ))}
            </ul>
          </div>
        )
      )}

      {tab === 'combos' && (
        <CombosTab
          items={data.skills}
          combos={data.rules.combos.map((combo) => ({ a: combo.skillA, b: combo.skillB, effects: combo.effects }))}
          method="setComboEffects"
          noun="技能"
          note="同一玩家同一回合用了这两个技能，额外触发下面的效果（不分先后，每对每回合一次）。用户 10-25 定：这一块先空着，以后再填。"
          rulesVersion={version}
          rules={rules}
          canWrite={canWrite}
          tx={tx}
        />
      )}

      {tab === 'settings' && (
        <SettingsTab
          key={`settings-${tableKey}`}
          settings={data.rules.settings}
          rules={rules}
          canWrite={canWrite}
          tx={tx}
        />
      )}

      {tab === 'counters' && (
        <PairTableTab
          key={`counters-${tableKey}`}
          table={{ ...COUNTER_TABLE, toEntry: (attacker, defender, values) => ({ attacker, defender, ...values }) }}
          rows={data.rules.counters.map((row) => ({
            a: row.attacker,
            b: row.defender,
            values: { attackBonus: row.attackBonus, defenseCut: row.defenseCut },
          }))}
          elements={data.elements}
          rules={rules}
          canWrite={canWrite}
          tx={tx}
        />
      )}

      {tab === 'generations' && (
        <PairTableTab
          key={`generations-${tableKey}`}
          table={{ ...GENERATION_TABLE, toEntry: (supporter, target, values) => ({ supporter, target, ...values }) }}
          rows={data.rules.generations.map((row) => ({
            a: row.supporter,
            b: row.target,
            values: { perPoint: row.perPoint },
          }))}
          elements={data.elements}
          rules={rules}
          canWrite={canWrite}
          tx={tx}
        />
      )}

      {tab === 'elementCombos' && (
        <CombosTab
          items={data.elements}
          combos={data.rules.elementCombos.map((combo) => ({
            a: combo.elementA,
            b: combo.elementB,
            effects: combo.effects,
          }))}
          method="setElementComboEffects"
          noun="属性"
          note="同一玩家同一回合，这两个属性的牌都用了技能，额外触发下面的效果（不分先后，每对每回合一次；同属性的两张不算）。"
          rulesVersion={version}
          rules={rules}
          canWrite={canWrite}
          tx={tx}
        />
      )}
    </section>
  );
};

export default BattleRulesPanel;

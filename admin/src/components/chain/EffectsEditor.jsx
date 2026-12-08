/**
 * 效果列表编辑器（对战改造第 3 步）：技能效果、技能组合效果共用（五行玩法第 2 步起属性组合也用）。最多 3 个效果，
 * 每个效果选种类、填数值（重伤、不能行动没有数值）和持续回合（治疗、回 Mana、直接扣血没有）。
 * 基础卡牌第 5 步（11-04）：几回合后治疗 / 回 Mana 那一栏填的是「过几回合生效」，输入框前后的字跟着换。
 */
import { effectKind, effectProblem, kindsForVersion, MAX_EFFECTS, newEffect } from '../../chain/effects';

/**
 * effects 是 [{ kind, value, duration }]（输入框里的值可以是字符串），onChange 收到新数组；
 * rulesVersion 是规则合约的版本，只列出这一版有的效果种类（不传按 v1）
 */
const EffectsEditor = ({ effects, onChange, rulesVersion = 1 }) => {
  // 改第 index 个效果的某个字段
  const update = (index, field, value) => (
    onChange(effects.map((effect, i) => (i === index ? { ...effect, [field]: value } : effect)))
  );

  return (
    <div className="space-y-2">
      {effects.length === 0 && <p className="text-xs text-siteWhite">没有效果（保存后这个技能 / 组合就什么都不做）。</p>}
      {effects.map((effect, index) => {
        const kind = effectKind(effect.kind);
        const problem = effectProblem(effect);

        return (
          <div key={index} className="flex flex-wrap items-center gap-2 text-xs">
            <select
              className="input py-1"
              value={effect.kind}
              onChange={(e) => update(index, 'kind', Number(e.target.value))}
            >
              {kindsForVersion(rulesVersion).map(
                (item) => <option key={item.id} value={item.id}>{item.label}（{item.target}）</option>,
              )}
            </select>
            {kind?.hasValue && (
              <label className="flex items-center gap-1">
                <span className="text-siteWhite">数值</span>
                <input
                  className="input w-20 py-1"
                  type="number"
                  min="1"
                  max="10000"
                  value={effect.value}
                  onChange={(e) => update(index, 'value', e.target.value)}
                />
              </label>
            )}
            {kind?.hasDuration && (
              <label className="flex items-center gap-1">
                <span className="text-siteWhite">{kind.delayed ? '过' : '持续'}</span>
                <input
                  className="input w-16 py-1"
                  type="number"
                  min="1"
                  max="255"
                  value={effect.duration}
                  onChange={(e) => update(index, 'duration', e.target.value)}
                />
                <span className="text-siteWhite">{kind.delayed ? '回合后生效' : '回合'}</span>
              </label>
            )}
            <button
              type="button"
              className="btn-ghost py-1"
              onClick={() => onChange(effects.filter((_, i) => i !== index))}
            >
              删掉
            </button>
            <span className={problem ? 'text-amber-400' : 'text-siteWhite'}>{problem || kind?.hint}</span>
          </div>
        );
      })}
      {effects.length < MAX_EFFECTS && (
        <button type="button" className="btn-ghost py-1 text-xs" onClick={() => onChange([...effects, newEffect()])}>
          + 加一个效果
        </button>
      )}
    </div>
  );
};

export default EffectsEditor;

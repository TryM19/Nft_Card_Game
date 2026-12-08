/**
 * 卡种的数值（对战改造第 3 步）：属性、原生值、额外出牌消耗、已发行 / 上限、回复公式，
 * 以及每个技能的使用次数、每回合上限、Mana 消耗、回 Mana 点数。「链上卡牌」页和资源库「卡牌」标签共用。
 */

/** 显示一个卡种的数值。data 是 useCardsData() 读到的数据（用来把编号翻成名称） */
const CardTypeStats = ({ card, data }) => {
  const elementName = data.elements.find((item) => item.id === card.elementId)?.name ?? `#${card.elementId}`;
  /** 技能编号 → 技能名称（找不到就显示编号） */
  const skillName = (id) => data.skills.find((item) => item.id === id)?.name ?? `#${id}`;

  return (
    <div className="space-y-1 text-xs">
      <p className="text-siteWhite">
        {elementName} · 原生值 {card.nativePoints} · 已发行 {card.totalSupply} / {card.maxSupply}
      </p>
      <p className="text-siteWhite">
        出牌消耗 3{card.extraPlayCost > 0 && ` + ${card.extraPlayCost}`}
        {card.manaFormulaId !== 0 && ` · 回复公式 #${card.manaFormulaId}${card.manaFormulaParams.length ? `（${card.manaFormulaParams.join(', ')}）` : ''}`}
      </p>
      {card.skills.length > 0 && (
        <ul className="space-y-0.5">
          {card.skills.map((skill) => (
            <li key={skill.skillId}>
              <span className="font-semibold">{skillName(skill.skillId)}</span>
              <span className="text-siteWhite">
                {' '}{skill.uses} 次{skill.perRoundLimit > 0 && `（每回合 ${skill.perRoundLimit}）`} · 耗 {skill.manaCost}
                {skill.manaRestore > 0 && ` · 回 ${skill.manaRestore}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default CardTypeStats;

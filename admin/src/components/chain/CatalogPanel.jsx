/**
 * 属性和技能（链改造阶段 D）：列表 + 新增。名称不能重复、只增不改（合约规则），新增前在页面上先查一遍。
 */
import { useState } from 'react';

import { utf8Bytes } from '../../chain/format';

const NAME_BYTES = 96;
const DESCRIPTION_BYTES = 512;

/** 名称输入框下面的字节数提示，超了变红 */
const ByteCount = ({ text, max }) => {
  const bytes = utf8Bytes(text);
  return <span className={`text-xs ${bytes > max ? 'text-red-400' : 'text-siteWhite'}`}>{bytes} / {max} 字节</span>;
};

/** 属性、技能面板（左右两栏） */
const CatalogPanel = ({ data, canWrite, tx }) => {
  const [elementName, setElementName] = useState('');
  const [skillName, setSkillName] = useState('');
  const [skillDescription, setSkillDescription] = useState('');

  const elementTaken = data.elements.some((item) => item.name === elementName);
  const skillTaken = data.skills.some((item) => item.name === skillName);
  const elementOk = elementName.length > 0 && utf8Bytes(elementName) <= NAME_BYTES && !elementTaken;

  const skillOk = skillName.length > 0
    && utf8Bytes(skillName) <= NAME_BYTES
    && !skillTaken
    && utf8Bytes(skillDescription) <= DESCRIPTION_BYTES;

  // 新增属性：成功后清空输入框
  const addElement = async (e) => {
    e.preventDefault();
    if (await tx.run('element', 'addElement', [elementName], `已新增属性「${elementName}」`)) setElementName('');
  };

  // 新增技能：成功后清空输入框
  const addSkill = async (e) => {
    e.preventDefault();

    if (await tx.run('skill', 'addSkill', [skillName, skillDescription], `已新增技能「${skillName}」`)) {
      setSkillName('');
      setSkillDescription('');
    }
  };

  return (
    <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="panel p-4 text-sm space-y-3">
        <h2 className="font-semibold text-base">属性（{data.elements.length}）</h2>
        <p className="text-xs text-siteWhite">名称不能重复（逐字节比较，「Fire」和「fire」算两个），建了就不能改、不能删。</p>
        {data.elements.length > 0 ? (
          <ul className="flex flex-wrap gap-2">
            {data.elements.map((item) => (
              <li key={item.id} className="px-2 py-1 rounded bg-white/10">#{item.id} {item.name}</li>
            ))}
          </ul>
        ) : <p className="text-siteWhite">还没有属性。建卡种前至少要有一个属性。</p>}
        <form onSubmit={addElement} className="flex flex-wrap items-center gap-2">
          <input
            className="input flex-1 min-w-[10rem]"
            placeholder="新属性名称，比如：火"
            value={elementName}
            onChange={(e) => setElementName(e.target.value)}
          />
          <ByteCount text={elementName} max={NAME_BYTES} />
          <button type="submit" className="btn-primary" disabled={!canWrite || !elementOk || !!tx.pending}>
            {tx.pending === 'element' ? '处理中…' : '新增属性'}
          </button>
        </form>
        {elementTaken && <p className="text-amber-400 text-xs">这个名称已经有了</p>}
      </div>

      <div className="panel p-4 text-sm space-y-3">
        <h2 className="font-semibold text-base">技能（{data.skills.length}）</h2>
        <p className="text-xs text-siteWhite">名称不能重复，建了就不能改、不能删。技能效果在下面「对战规则」里按编号配（可以改）。</p>
        {data.skills.length > 0 ? (
          <ul className="space-y-1">
            {data.skills.map((item) => (
              <li key={item.id}>
                <span className="font-semibold">#{item.id} {item.name}</span>
                {item.description && <span className="text-siteWhite">：{item.description}</span>}
              </li>
            ))}
          </ul>
        ) : <p className="text-siteWhite">还没有技能。</p>}
        <form onSubmit={addSkill} className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="input flex-1 min-w-[10rem]"
              placeholder="新技能名称，比如：焰斩"
              value={skillName}
              onChange={(e) => setSkillName(e.target.value)}
            />
            <ByteCount text={skillName} max={NAME_BYTES} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="input flex-1 min-w-[10rem]"
              placeholder="技能说明（可不填）"
              value={skillDescription}
              onChange={(e) => setSkillDescription(e.target.value)}
            />
            <ByteCount text={skillDescription} max={DESCRIPTION_BYTES} />
            <button type="submit" className="btn-primary" disabled={!canWrite || !skillOk || !!tx.pending}>
              {tx.pending === 'skill' ? '处理中…' : '新增技能'}
            </button>
          </div>
        </form>
        {skillTaken && <p className="text-amber-400 text-xs">这个名称已经有了</p>}
      </div>
    </section>
  );
};

export default CatalogPanel;

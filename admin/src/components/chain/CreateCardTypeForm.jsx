/**
 * 创建卡种（链改造阶段 D5）。三步：
 *   1. 填表、选卡面 → 「生成元数据」：卡面传到 IPFS（资源服务），按表单生成元数据 JSON 也传到 IPFS
 *   2. 预览：卡面、元数据、即将写上链的参数
 *   3. 「上链创建」：钱包确认 createCardType。上链的参数全部取自资源服务返回的元数据，保证两边一致
 * 卡种建了就不能改、不能删，名称也不能再用，所以要先预览再上链。
 * 对战改造（10-26）起是卡牌合约 v2：多填额外出牌消耗、Mana 回复公式，每个技能多填使用次数、每回合上限、
 * Mana 消耗、回 Mana 点数，这些也是建了就不能改（技能效果的数值在「对战规则」里配，可以改）。
 */
import { useEffect, useMemo, useState } from 'react';

import { request, toForm } from '../../api';
import { utf8Bytes } from '../../chain/format';
import { ipfsToHttp } from './CardFace';

const NAME_BYTES = 96;
const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif'; // 卡面不收 SVG（资源服务也会按文件内容再查一遍）
const MAX_UINT8 = 255;
const MAX_FORMULA_PARAMS = 4;

/** 从元数据里取出上链要用的参数（卡牌合约 v2 的 CardTypeInput 结构体） */
export const chainArgsFromMetadata = (metadata, metadataCid) => {
  const attribute = (type) => metadata.attributes.find((item) => item.trait_type === type)?.value;
  const { properties } = metadata;

  return {
    name: metadata.name,
    elementId: properties.elementId,
    nativePoints: attribute('Native Points'),
    extraPlayCost: properties.extraPlayCost,
    manaFormulaId: properties.manaFormula.id,
    manaFormulaParams: properties.manaFormula.params,
    skills: properties.skills.map((skill) => ({
      skillId: skill.id,
      uses: skill.uses,
      perRoundLimit: skill.perRoundLimit,
      manaCost: skill.manaCost,
      manaRestore: skill.manaRestore,
    })),
    maxSupply: BigInt(attribute('Max Supply')),
    metadataCID: metadataCid,
  };
};

/** 是不是 min ~ max 的整数（输入框里的字符串也行） */
const isIntIn = (value, min, max) => {
  const number = Number(value);
  return value !== '' && Number.isInteger(number) && number >= min && number <= max;
};

/** 公式参数输入框（逗号分隔）→ 数字数组；空的返回 [] */
const parseParams = (text) => (text.trim() === '' ? [] : text.split(/[,，]/).map((item) => Number(item.trim())));

/**
 * 一个技能刚勾上时的默认值：用 1 次、每回合最多 1 次、不耗 Mana、不回 Mana。
 * 每回合上限的默认值基础卡牌第 5 步（11-04）从 0（不限）改成 1：用户定「没注明一回合能用几次的技能，默认每回合 1 次」
 */
const newSkillRow = (id) => ({ id, uses: '1', perRoundLimit: '1', manaCost: '0', manaRestore: '0' });

/** 创建卡种的表单。onCreated 在上链成功后调用 */
const CreateCardTypeForm = ({ data, canWrite, tx, notify, onCreated }) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [elementId, setElementId] = useState('');
  const [nativePoints, setNativePoints] = useState('5');
  const [maxSupply, setMaxSupply] = useState('1000');
  const [extraPlayCost, setExtraPlayCost] = useState('0');
  const [formulaId, setFormulaId] = useState('0');
  const [formulaParams, setFormulaParams] = useState('');
  const [skillRows, setSkillRows] = useState([]); // 选中的技能和它们的对战数值
  const [file, setFile] = useState(null);
  const [preparing, setPreparing] = useState(false);
  const [prepared, setPrepared] = useState(null); // { metadata, metadataCid, imageUrl, args }

  const preview = useMemo(() => (file ? URL.createObjectURL(file) : ''), [file]);
  // 换图或组件卸载时释放本地预览地址
  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview]);

  const nameBytes = utf8Bytes(name);
  const nameTaken = data.cardTypes.some((card) => card.name === name);
  const params = parseParams(formulaParams);
  const skillName = (id) => data.skills.find((item) => item.id === id)?.name ?? `#${id}`;

  const skillProblems = skillRows.flatMap((row) => {
    const label = `技能「${skillName(row.id)}」`;

    return [
      !isIntIn(row.uses, 1, MAX_UINT8) && `${label}的使用次数要是 1 ~ 255`,
      isIntIn(row.uses, 1, MAX_UINT8)
      && !isIntIn(row.perRoundLimit, 0, Number(row.uses))
      && `${label}的每回合上限要是 0 ~ 使用次数`,
      !isIntIn(row.manaCost, 0, MAX_UINT8) && `${label}的 Mana 消耗要是 0 ~ 255`,
      !isIntIn(row.manaRestore, 0, MAX_UINT8) && `${label}的回 Mana 点数要是 0 ~ 255`,
    ];
  });

  const problems = [
    !name && '填卡种名称',
    nameBytes > NAME_BYTES && `名称超过 ${NAME_BYTES} 字节`,
    nameTaken && '这个卡种名称已经有了',
    !elementId && '选属性',
    !isIntIn(nativePoints, 1, 15) && '原生值要是 1 ~ 15 的整数',
    !isIntIn(maxSupply, 1, 1_000_000) && '发行上限要是 1 ~ 1,000,000 的整数',
    !isIntIn(extraPlayCost, 0, MAX_UINT8) && '额外出牌消耗要是 0 ~ 255 的整数',
    !isIntIn(formulaId, 0, MAX_UINT8) && '回复公式编号要是 0 ~ 255 的整数',
    Number(formulaId) === 0 && params.length > 0 && '默认公式（编号 0）不能带参数',
    params.length > MAX_FORMULA_PARAMS && `公式参数最多 ${MAX_FORMULA_PARAMS} 个`,
    params.some((value) => !Number.isInteger(value)) && '公式参数要是整数，用逗号分开',
    ...skillProblems,
    description.length > 1000 && '说明最多 1000 个字',
    !file && '选卡面图片',
  ].filter(Boolean);

  // 表单一改，之前生成的预览就作废（要重新生成）
  useEffect(
    () => setPrepared(null),
    [name, description, elementId, nativePoints, maxSupply, extraPlayCost, formulaId, formulaParams, skillRows, file],
  );

  // 勾选 / 取消一个技能，最多 5 个
  const toggleSkill = (id) => {
    setSkillRows((current) => {
      if (current.some((row) => row.id === id)) return current.filter((row) => row.id !== id);
      return current.length >= 5 ? current : [...current, newSkillRow(id)];
    });
  };

  // 改一个技能的某个对战数值
  const updateSkillRow = (id, field, value) => {
    setSkillRows((current) => current.map((row) => (row.id === id ? { ...row, [field]: value } : row)));
  };

  // 第 1 步：传卡面、生成元数据（都存到 IPFS），成功后进入预览
  const prepare = async (e) => {
    e.preventDefault();
    setPreparing(true);

    try {
      const image = await request('/api/admin/ipfs/images', { method: 'POST', form: toForm({ file, name }) });
      const element = data.elements.find((item) => item.id === Number(elementId));

      const result = await request('/api/admin/ipfs/metadata', {
        method: 'POST',
        json: {
          name,
          description,
          imageCid: image.cid,
          element: { id: element.id, name: element.name },
          nativePoints: Number(nativePoints),
          maxSupply: Number(maxSupply),
          extraPlayCost: Number(extraPlayCost),
          manaFormula: { id: Number(formulaId), params },
          skills: skillRows.map((row) => {
            const skill = data.skills.find((item) => item.id === row.id);

            return {
              id: skill.id,
              name: skill.name,
              description: skill.description,
              uses: Number(row.uses),
              perRoundLimit: Number(row.perRoundLimit),
              manaCost: Number(row.manaCost),
              manaRestore: Number(row.manaRestore),
            };
          }),
        },
      });

      setPrepared({
        metadata: result.metadata,
        metadataCid: result.cid,
        imageUrl: ipfsToHttp(result.metadata.image),
        args: chainArgsFromMetadata(result.metadata, result.cid),
      });
    } catch (err) {
      notify(`生成元数据失败：${err.message}`, 'error');
    } finally {
      setPreparing(false);
    }
  };

  // 第 3 步：上链创建，参数取自元数据
  const create = async () => {
    const { args } = prepared;
    const ok = await tx.run('create', 'createCardType', [args], `已创建卡种「${args.name}」`);

    if (ok) {
      setName('');
      setDescription('');
      setExtraPlayCost('0');
      setFormulaId('0');
      setFormulaParams('');
      setSkillRows([]);
      setFile(null);
      setPrepared(null);
      onCreated?.();
    }
  };

  if (data.elements.length === 0) {
    return <p className="text-amber-400 text-sm">建卡种前要先在下面「属性」里新增至少一个属性。</p>;
  }

  return (
    <div className="space-y-4">
      <form onSubmit={prepare} className="grid grid-cols-1 md:grid-cols-[1fr_12rem] gap-4">
        <div className="space-y-3">
          <label className="block space-y-1">
            <span className="text-siteWhite">卡种名称（上链后不能改，名称不能重复）</span>
            <div className="flex items-center gap-2">
              <input
                className="input flex-1"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="比如：烈焰骑士"
              />
              <span className={`text-xs ${nameBytes > NAME_BYTES ? 'text-red-400' : 'text-siteWhite'}`}>
                {nameBytes} / {NAME_BYTES} 字节
              </span>
            </div>
          </label>
          <label className="block space-y-1">
            <span className="text-siteWhite">说明（只写进元数据，可不填）</span>
            <textarea
              className="input w-full"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-4">
            <label className="space-y-1">
              <span className="block text-siteWhite">属性</span>
              <select className="input" value={elementId} onChange={(e) => setElementId(e.target.value)}>
                <option value="">选择属性</option>
                {data.elements.map((item) => <option key={item.id} value={item.id}>#{item.id} {item.name}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="block text-siteWhite">原生值（1 ~ 15）</span>
              <input
                className="input w-24"
                type="number"
                min="1"
                max="15"
                value={nativePoints}
                onChange={(e) => setNativePoints(e.target.value)}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-siteWhite">发行上限（1 ~ 1,000,000）</span>
              <input
                className="input w-36"
                type="number"
                min="1"
                max="1000000"
                value={maxSupply}
                onChange={(e) => setMaxSupply(e.target.value)}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-siteWhite" title="每次出这张牌，在统一消耗 3 之外多扣的 Mana">额外出牌消耗（0 ~ 255）</span>
              <input
                className="input w-24"
                type="number"
                min="0"
                max="255"
                value={extraPlayCost}
                onChange={(e) => setExtraPlayCost(e.target.value)}
              />
            </label>
          </div>
          <div className="flex flex-wrap items-end gap-4">
            <label className="space-y-1">
              <span className="block text-siteWhite">Mana 回复公式编号</span>
              <input
                className="input w-24"
                type="number"
                min="0"
                max="255"
                value={formulaId}
                onChange={(e) => setFormulaId(e.target.value)}
              />
            </label>
            {Number(formulaId) !== 0 && (
              <label className="space-y-1">
                <span className="block text-siteWhite">公式参数（整数，逗号分开，最多 4 个）</span>
                <input
                  className="input w-48"
                  value={formulaParams}
                  onChange={(e) => setFormulaParams(e.target.value)}
                  placeholder="比如：2, 1"
                />
              </label>
            )}
            <p className="text-xs text-siteWhite flex-1 min-w-[14rem]">
              0 = 默认公式：这张牌只分防御时回 3 + 本回合用的「回 Mana」技能点数。规则合约 v1 只有默认公式，填别的编号也按默认算。
            </p>
          </div>
          <div className="space-y-2">
            <span className="block text-siteWhite">技能（最多 5 个，已选 {skillRows.length}）</span>
            {data.skills.length === 0 ? <p className="text-xs text-siteWhite">还没有技能，可以不选。</p> : (
              <div className="flex flex-wrap gap-2">
                {data.skills.map((skill) => {
                  const selected = skillRows.some((row) => row.id === skill.id);

                  return (
                    <label
                      key={skill.id}
                      className={`px-2 py-1 rounded cursor-pointer ${selected ? 'bg-siteViolet' : 'bg-white/10'}`}
                    >
                      <input
                        type="checkbox"
                        className="hidden"
                        checked={selected}
                        onChange={() => toggleSkill(skill.id)}
                      />
                      #{skill.id} {skill.name}
                    </label>
                  );
                })}
              </div>
            )}
            {skillRows.length > 0 && (
              <div className="space-y-1">
                <p className="text-xs text-siteWhite">
                  每个技能的对战数值（建了就不能改）：使用次数 = 每场能用几次；每回合上限默认 1，填 0 = 不单独限制；
                  回 Mana = 只分防御的回合主动用一次多回几点。技能效果的数值在「对战规则」里配。
                </p>
                {skillRows.map((row) => (
                  <div key={row.id} className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="w-24 truncate font-semibold">#{row.id} {skillName(row.id)}</span>
                    {[
                      ['uses', '使用次数'],
                      ['perRoundLimit', '每回合上限'],
                      ['manaCost', 'Mana 消耗'],
                      ['manaRestore', '回 Mana'],
                    ].map(([field, label]) => (
                      <label key={field} className="flex items-center gap-1">
                        <span className="text-siteWhite">{label}</span>
                        <input
                          className="input w-16 py-1"
                          type="number"
                          min="0"
                          max="255"
                          value={row[field]}
                          onChange={(e) => updateSkillRow(row.id, field, e.target.value)}
                        />
                      </label>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <span className="block text-siteWhite">卡面（PNG / JPG / WebP / GIF）</span>
          <div className="aspect-[260/335] bg-black/30 rounded-lg overflow-hidden flex items-center justify-center">
            {preview ? (
              <img src={preview} alt="卡面预览" className="w-full h-full object-cover" />
            ) : (
              <span className="text-xs text-siteWhite">还没选图</span>
            )}
          </div>
          <label className="btn-ghost cursor-pointer block text-center">
            选择图片
            <input
              type="file"
              className="hidden"
              accept={IMAGE_ACCEPT}
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        <div className="md:col-span-2 flex flex-wrap items-center gap-3">
          <button type="submit" className="btn-primary" disabled={problems.length > 0 || preparing}>
            {preparing ? '上传卡面、生成元数据中…' : '1. 生成元数据（传到 IPFS）'}
          </button>
          {problems.length > 0 && <span className="text-xs text-amber-400">还要：{problems.join('、')}</span>}
        </div>
      </form>

      {prepared && (
        <div className="border border-siteViolet/60 rounded-lg p-3 space-y-3">
          <h3 className="font-semibold">2. 预览（确认无误再上链；卡种建了就不能改、不能删）</h3>
          <div className="grid grid-cols-1 md:grid-cols-[10rem_1fr] gap-4">
            <img src={prepared.imageUrl} alt="IPFS 上的卡面" className="w-full max-w-[10rem] rounded-lg" />
            <div className="space-y-2 text-xs">
              <p>
                <span className="text-siteWhite">元数据 CID：</span>
                <span className="font-mono break-all">{prepared.metadataCid}</span>
              </p>
              <p className="text-siteWhite">即将上链的参数：</p>
              <pre className="bg-black/30 rounded p-2 overflow-x-auto">{`createCardType({
  名称          "${prepared.args.name}",
  属性编号      ${prepared.args.elementId},
  原生值        ${prepared.args.nativePoints},
  额外出牌消耗  ${prepared.args.extraPlayCost},
  回复公式      ${prepared.args.manaFormulaId}${prepared.args.manaFormulaParams.length ? ` [${prepared.args.manaFormulaParams.join(', ')}]` : ''},
  技能          ${prepared.args.skills.length === 0 ? '无' : prepared.args.skills.map((skill) => `#${skill.skillId}（${skill.uses} 次、每回合 ${skill.perRoundLimit || '不限'}、耗 ${skill.manaCost}、回 ${skill.manaRestore}）`).join('\n                ')},
  发行上限      ${prepared.args.maxSupply},
  元数据CID     "${prepared.args.metadataCID}"
})`}
              </pre>
              <details>
                <summary className="cursor-pointer text-siteWhite">元数据 JSON</summary>
                <pre className="bg-black/30 rounded p-2 overflow-x-auto">
                  {JSON.stringify(prepared.metadata, null, 2)}
                </pre>
              </details>
            </div>
          </div>
          <button type="button" className="btn-primary" disabled={!canWrite || !!tx.pending} onClick={create}>
            {tx.pending === 'create' ? '等钱包确认、上链中…' : '3. 上链创建（钱包确认）'}
          </button>
          {!canWrite && <p className="text-xs text-amber-400">要连上管理员的钱包、并在正确的网络上才能上链。</p>}
        </div>
      )}
    </div>
  );
};

export default CreateCardTypeForm;

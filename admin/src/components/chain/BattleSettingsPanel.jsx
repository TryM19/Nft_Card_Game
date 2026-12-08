/**
 * 对战设置（对战改造第 3 步）：卡牌合约登记的对战合约、对战合约用的规则合约、连续超时上限、配置版本，
 * 以及规则合约 v1 写死的公共数值（只显示）。
 * 三个合约的管理员都是卡牌合约的管理员，所以「能不能改」和其它面板一样看 canWrite。
 */
import { useState } from 'react';
import { isAddress } from 'viem';

import { battleContractAt } from '../../chain/config';
import { shortAddress } from '../../chain/format';

// 规则合约 v1 和对战合约写死的数值（用户 10-26 定），后台改不了，换新版合约才能改
const FIXED_RULES = [
  ['开局 HP / Mana', '100 / 15（没有上限）'],
  ['出牌消耗', '统一 3 + 卡牌的额外出牌消耗'],
  ['全防御回 Mana', '3 + 本回合用的回 Mana 技能点数'],
  ['没行动的回合', '+1 Mana'],
  ['每回合出牌', '最多 3 张'],
  ['携带', '8 张（同一卡种可以带多张）'],
  ['盖牌 / 亮牌', '30 秒 / 15 秒'],
  ['回合上限', '30 回合，到了按终局判定（比剩余 HP）'],
];

/** 一行「名称：当前值 + 改的输入框和按钮」 */
const SettingRow = ({ label, value, title, placeholder, valid, buttonText, pendingKey, canWrite, tx, onSubmit }) => {
  const [input, setInput] = useState('');

  // 提交：成功后清空输入框
  const submit = async (e) => {
    e.preventDefault();
    if (await onSubmit(input.trim())) setInput('');
  };

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
      <span className="text-siteWhite w-28">{label}</span>
      <span className="font-mono min-w-[8rem]" title={title}>{value}</span>
      <input
        className="input flex-1 min-w-[12rem]"
        placeholder={placeholder}
        value={input}
        onChange={(e) => setInput(e.target.value)}
      />
      <button type="submit" className="btn-ghost" disabled={!canWrite || !valid(input.trim()) || !!tx.pending}>
        {tx.pending === pendingKey ? '处理中…' : buttonText}
      </button>
    </form>
  );
};

/** 对战设置面板 */
const BattleSettingsPanel = ({ data, canWrite, tx }) => {
  const { battle, rules } = data;
  const battleContract = battle ? battleContractAt(battle.address) : null;
  const isContractAddress = (text) => isAddress(text);

  return (
    <section className="panel p-4 text-sm space-y-4">
      <h2 className="font-semibold text-base">对战设置</h2>

      <div className="space-y-2">
        <SettingRow
          label="对战合约"
          value={battle ? shortAddress(battle.address) : '还没登记'}
          title={battle?.address}
          placeholder="新的对战合约地址 0x…"
          valid={isContractAddress}
          buttonText="登记"
          pendingKey="battle"
          canWrite={canWrite}
          tx={tx}
          onSubmit={(address) => tx.run('battle', 'setBattleContract', [address], '已登记对战合约')}
        />
        <p className="text-xs text-amber-400">换对战合约时，旧合约里还没结束的对局就不再锁卡了，要在没有进行中的对局时换。</p>

        {battle && (
          <>
            <SettingRow
              label="规则合约"
              value={rules ? shortAddress(rules.address) : '还没设置'}
              title={battle.rulesAddress}
              placeholder="新的规则合约地址 0x…"
              valid={isContractAddress}
              buttonText="切换"
              pendingKey="rules"
              canWrite={canWrite}
              tx={tx}
              onSubmit={(address) => tx.run('rules', 'setRules', [address], '已切换规则合约（只影响之后开房的对局）', battleContract)}
            />
            <SettingRow
              label="连续超时上限"
              value={`${battle.timeoutLimit} 回合`}
              placeholder="新的上限（1 ~ 255）"
              valid={(text) => /^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= 255}
              buttonText="修改"
              pendingKey="timeout"
              canWrite={canWrite}
              tx={tx}
              onSubmit={(text) => tx.run(
                'timeout',
                'setTimeoutLimit',
                [Number(text)],
                `连续超时上限改成 ${text} 回合（进行中的对局也立即生效）`,
                battleContract,
              )}
            />
            <p className="text-xs text-siteWhite">
              对局总数 {battle.matchCount}
              {rules && ` · 规则配置版本 ${rules.configVersion}（每改一次表加 1，每局按开局时的版本算）`}
            </p>
          </>
        )}
      </div>

      <details>
        <summary className="cursor-pointer text-siteWhite">写死的规则（后台改不了，换新版合约才能改）</summary>
        <dl className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-xs">
          {FIXED_RULES.map(([label, value]) => (
            <div key={label} className="flex gap-2">
              <dt className="text-siteWhite w-28 shrink-0">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </details>
    </section>
  );
};

export default BattleSettingsPanel;

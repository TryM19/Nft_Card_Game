/**
 * 「资源库」页面：卡牌、战场、界面素材三个标签页。
 * 链改造阶段 D 从 App.jsx 原样搬过来；10-25 起「卡牌」标签显示链上卡种（只读），原来的卡牌图片搬到「美术资源」页。
 * 基础卡牌第 5 步（11-04）：「卡牌」标签能传替换卡面，所以也传 notify 给它弹提示。
 */
import { useState } from 'react';

import CardTypesView from './chain/CardTypesView';
import CollectionPanel from './CollectionPanel';
import UiAssetsPanel from './UiAssetsPanel';

const TABS = [
  { id: 'cards', label: '卡牌' },
  { id: 'battlegrounds', label: '战场' },
  { id: 'ui', label: '界面素材' },
];

/** 资源库：上面一排标签，下面显示对应的管理面板 */
const ResourceLibrary = ({ notify }) => {
  const [tab, setTab] = useState('cards');

  return (
    <div>
      <nav className="flex gap-1 mb-6 border-b border-white/10">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-4 py-2 text-sm font-semibold border-b-2 transition-colors ${
              tab === item.id ? 'border-siteViolet text-white' : 'border-transparent text-siteWhite hover:text-white'
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {tab === 'cards' && <CardTypesView notify={notify} />}
      {tab === 'battlegrounds' && (
        <CollectionPanel
          resource="battlegrounds"
          label="战场"
          hint="玩家在「Choose Battleground」页面看到的就是这里「启用」的战场。key 是游戏记住玩家选择用的，创建后不能改。"
          aspect="aspect-[16/9]"
          withKey
          notify={notify}
        />
      )}
      {tab === 'ui' && <UiAssetsPanel notify={notify} />}
    </div>
  );
};

export default ResourceLibrary;

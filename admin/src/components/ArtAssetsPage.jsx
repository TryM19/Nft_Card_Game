/**
 * 「美术资源」页面（10-25）：原来资源库「卡牌」标签里的卡牌图片，原样搬过来管理。
 * 游戏已经停用这些图片（资源清单不再返回卡牌），先保留，以后做卡面时可以参考或复用。
 */
import CollectionPanel from './CollectionPanel';

/** 美术资源：目前只有旧卡牌图片一类 */
const ArtAssetsPage = ({ notify }) => (
  <CollectionPanel
    resource="cards"
    label="卡牌图片"
    hint="原来游戏对战用的卡牌图片。游戏已经停用（资源清单不再返回它们，游戏用自己打包的默认卡面），这里只是保留，增删改不影响游戏。"
    aspect="aspect-[260/335]"
    notify={notify}
  />
);

export default ArtAssetsPage;

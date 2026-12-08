/** 卡池、选牌及对战详情共用竖版卡图。其他卡种从链上元数据中读图。 */
import React, { createContext, useContext, useEffect, useState } from 'react';

import { ASSET_API_URL } from '../assets/assetStore';
import { gameCardArtUrl } from '../assets/cardArt';

const cache = new Map(); // 元数据 CID → Promise<图片地址>

// 审核页可为当前视图单独指定候选插画。
export const CardArtContext = createContext(null);

/** ipfs://CID → 资源服务上能打开的地址 */
const ipfsToHttp = (uri) => `${ASSET_API_URL}/ipfs/${uri.replace(/^ipfs:\/\//, '')}`;

/** 返回竖图地址。链上元数据按 CID 缓存，失败时下次重试。 */
export const loadImageUrl = (metadataCID, cardId, name) => {
  const directUrl = gameCardArtUrl(cardId, 'portrait', name);
  if (directUrl) return Promise.resolve(directUrl);
  if (!metadataCID || !ASSET_API_URL) return Promise.reject(new Error('没有可读取的卡牌元数据'));

  if (!cache.has(metadataCID)) {
    const promise = fetch(`${ASSET_API_URL}/ipfs/${metadataCID}`).then(async (res) => {
      if (!res.ok) throw new Error(`读元数据失败（HTTP ${res.status}）`);
      const metadata = await res.json();

      if (typeof metadata.image !== 'string' || !metadata.image.startsWith('ipfs://')) {
        throw new Error('元数据里没有 ipfs:// 图片');
      }

      return ipfsToHttp(metadata.image);
    });

    promise.catch(() => cache.delete(metadataCID));
    cache.set(metadataCID, promise);
  }

  return cache.get(metadataCID);
};

/** 展示指定卡种的竖图，className 控制大小。 */
const CardFace = ({ metadataCID, cardId, name, className = 'w-full' }) => {
  const [metadataImage, setMetadataImage] = useState(null);
  const previewUrl = useContext(CardArtContext)?.[cardId]?.originalUrl;
  const directUrl = previewUrl ?? gameCardArtUrl(cardId, 'portrait', name);

  // 本地图和后台替换图可以立即显示。其余等待读取当前 CID，切牌后忽略旧请求。
  useEffect(() => {
    if (directUrl || !ASSET_API_URL || !metadataCID) return undefined;
    let alive = true;
    loadImageUrl(metadataCID).then((url) => {
      if (alive) setMetadataImage({ cid: metadataCID, url });
    }, () => {});

    return () => {
      alive = false;
    };
  }, [metadataCID, directUrl]);

  const displayUrl = directUrl ?? (metadataImage && metadataImage.cid === metadataCID ? metadataImage.url : null);

  return (
    <div className={`${className} aspect-[260/335] bg-black/40 rounded-md overflow-hidden flex items-center justify-center`}>
      {displayUrl
        ? <img src={displayUrl} alt={name} className="w-full h-full object-cover" />
        : <span className="font-rajdhani text-siteWhite text-sm p-1 text-center">{name}</span>}
    </div>
  );
};

export default CardFace;

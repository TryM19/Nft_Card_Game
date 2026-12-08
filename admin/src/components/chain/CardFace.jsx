/**
 * 卡面（链改造阶段 D）：按卡种的元数据 CID，从资源服务的 /ipfs/ 读出元数据，再显示里面 image 指向的图片。
 * 同一个 CID 的内容永远不变，读过一次就记在内存里。
 */
import { useEffect, useState } from 'react';

import { API_URL } from '../../api';

const cache = new Map(); // 元数据 CID → Promise<图片地址>

/** ipfs://CID → 资源服务上能打开的地址 */
export const ipfsToHttp = (uri) => `${API_URL}/ipfs/${uri.replace(/^ipfs:\/\//, '')}`;

/** 读元数据，返回图片的浏览器地址；读不到就抛错 */
const loadImageUrl = (metadataCID) => {
  if (!cache.has(metadataCID)) {
    const promise = fetch(`${API_URL}/ipfs/${metadataCID}`).then(async (res) => {
      if (!res.ok) throw new Error(res.status === 404 ? '资源服务里没有这个元数据' : `读元数据失败（HTTP ${res.status}）`);
      const metadata = await res.json();

      if (typeof metadata.image !== 'string' || !metadata.image.startsWith('ipfs://')) {
        throw new Error('元数据里没有 ipfs:// 图片');
      }

      return ipfsToHttp(metadata.image);
    });

    promise.catch(() => cache.delete(metadataCID)); // 失败的不缓存，下次重试
    cache.set(metadataCID, promise);
  }

  return cache.get(metadataCID);
};

/** 显示一个卡种的卡面；读不到时显示原因 */
const CardFace = ({ metadataCID, alt }) => {
  const [state, setState] = useState({ url: '', error: '' });

  // 元数据 CID 变了就重新读
  useEffect(() => {
    let alive = true;
    setState({ url: '', error: '' });

    loadImageUrl(metadataCID).then(
      (url) => alive && setState({ url, error: '' }),
      (err) => alive && setState({ url: '', error: err.message }),
    );

    return () => {
      alive = false;
    };
  }, [metadataCID]);

  return (
    <div className="aspect-[260/335] bg-black/30 rounded-lg overflow-hidden flex items-center justify-center">
      {state.url && <img src={state.url} alt={alt} className="w-full h-full object-cover" />}
      {!state.url && <span className="text-xs text-siteWhite p-2 text-center">{state.error || '读取卡面…'}</span>}
    </div>
  );
};

export default CardFace;

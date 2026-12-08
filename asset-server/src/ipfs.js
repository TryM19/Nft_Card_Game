/**
 * IPFS 客户端：调 Kubo 节点的 RPC 接口（/api/v0/*，只接受 POST）。
 * 只用 Node 自带的 fetch、FormData、Blob，不加依赖。
 * 写成工厂函数，测试时可以换成假的，只要实现同样的 add / cat / isPinned / version。
 */

// 上传参数全部写明，不依赖 Kubo 的默认值：以后 Kubo 改默认值、或者换别的 IPFS 服务重新上传，
// 只要参数相同，同样的内容就得到同样的 CID（链上记的元数据 CID 才能对得上）。
// 10-22 对照 Kubo v0.43.1 文档：这几项就是 CIDv1 下的默认值；单个节点最多 174 个子链接也是默认值。
export const ADD_PARAMS = {
  'cid-version': '1',
  'raw-leaves': 'true',
  chunker: 'size-262144',
  hash: 'sha2-256',
  pin: 'true',
};

/** IPFS 出错时抛这个：节点连不上是 503，节点返回错误是 502，错误处理中间件按 status 返回 */
export class IpfsError extends Error {
  // message 返回给前端；status 是 HTTP 状态码
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** 创建 IPFS 客户端，apiUrl 是 Kubo RPC 的地址（比如 http://127.0.0.1:5001），返回 { add, cat, isPinned, version } */
export const createIpfsClient = (apiUrl) => {
  const base = `${apiUrl.replace(/\/+$/, '')}/api/v0`;

  /** 调一个 RPC 命令：拼好查询参数发 POST，连不上抛 503，Kubo 返回错误抛 502（带上 Kubo 的错误信息） */
  const call = async (command, { query = {}, body, timeoutMs = 30_000 } = {}) => {
    const url = new URL(`${base}/${command}`);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);

    let res;

    try {
      res = await fetch(url, { method: 'POST', body, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      throw new IpfsError(`IPFS 节点连不上（${apiUrl}）：${err.message}`, 503);
    }

    if (!res.ok) {
      const text = await res.text();
      let message = text;

      try {
        message = JSON.parse(text).Message ?? text;
      } catch {
        // Kubo 偶尔返回纯文本错误，原样带上
      }

      throw new IpfsError(`IPFS ${command} 失败：${message}`, 502);
    }

    return res;
  };

  return {
    /** 上传一份内容并 pin 住（不会被垃圾回收），返回 CID。同样的内容总是得到同一个 CID */
    async add(buffer, filename = 'file') {
      const form = new FormData();
      form.append('file', new Blob([buffer]), filename);
      const res = await call('add', { query: ADD_PARAMS, body: form });
      const { Hash } = await res.json();
      return Hash;
    },

    /** 读出一个 CID 的全部内容（Buffer）。offline：只在本机找，没有就马上报错，不去网络上等别人的节点 */
    async cat(cid) {
      const res = await call('cat', { query: { arg: cid, offline: 'true' }, timeoutMs: 10_000 });
      return Buffer.from(await res.arrayBuffer());
    },

    /**
     * 这个 CID 是不是 pin 在本节点上（我们上传的内容都 pin 住了）。链改造阶段 E 加：
     * 资源服务换了实例（数据库不同）时，/ipfs/<CID> 靠它认出自己节点上的内容。
     * 没 pin、CID 不合法都返回 false（Kubo 对这两种都回 500）；节点连不上照样抛 503
     */
    async isPinned(cid) {
      try {
        const res = await call('pin/ls', { query: { arg: cid, type: 'recursive', offline: 'true' }, timeoutMs: 5_000 });
        const { Keys } = await res.json();
        return !!Keys?.[cid];
      } catch (err) {
        if (err.status === 502) return false;
        throw err;
      }
    },

    /** Kubo 的版本号，用来确认节点连得上 */
    async version() {
      const res = await call('version', { timeoutMs: 5_000 });
      return (await res.json()).Version;
    },
  };
};

/**
 * 战斗页小人走动的实时同步（前端美化第 3 步，10-30）：连资源服务的 WebSocket 中转（asset-server/src/battleRelay.js）。
 *   - 发：我的小人的位置、朝向、在不在走（我这边的坐标）。走动时每 100 毫秒最多一条，停下时补一条，站着时 2 秒一条；
 *     enabled 为 false 时一条都不发——盖牌期整段不发，对方看到我的小人站着不动，看不出我去拿了哪张牌
 *   - 收：对手的位置，转 180° 到我这边的坐标，放进 remoteRef 给 3D 场景用（场景里的对手小人自己走过去）
 *   - 断了自动重连（1、2、4…秒，最多 10 秒）；没配资源服务地址就什么都不做
 * 只影响画面，不上链、不影响胜负。
 */
import { useCallback, useEffect, useRef } from 'react';

import { ASSET_API_URL } from '../assets/assetStore';
import { mirror } from '../components/battle/layout';

const SEND_INTERVAL_MS = 100;
const IDLE_INTERVAL_MS = 2000;

/** 坐标、角度保留两位小数，消息短一点 */
const round2 = (value) => Math.round(value * 100) / 100;

/**
 * battle：对战合约地址；matchId：对局编号；me / opponent：我和对手的钱包地址；enabled：现在能不能发我的位置。
 * 返回 { remoteRef, sendMyState }：remoteRef.current 是对手的位置 { x, z, facing }（还没收到是 null）；
 * sendMyState(我的小人) 每一帧调用，什么时候真发出去由这里决定
 */
export const useAvatarSync = ({ battle, matchId, me, opponent, enabled }) => {
  const remoteRef = useRef(null);
  const socketRef = useRef(null);
  const lastSent = useRef({ at: 0, x: Number.NaN, z: Number.NaN, moving: false });
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  // 连上中转；收到对手的位置就转到我这边的坐标存起来；断了过一会儿重连；离开页面时关掉
  useEffect(() => {
    if (!ASSET_API_URL || !battle || !matchId || !me || !opponent) return undefined;
    const url = `${ASSET_API_URL.replace(/^http/i, 'ws')}/ws/battle?room=${battle.toLowerCase()}:${matchId}&player=${me.toLowerCase()}`;
    const them = opponent.toLowerCase();
    let closed = false;
    let retries = 0;
    let timer = null;

    /** 连一次；连上后把「上次发送」清零，下一帧马上发一次我现在的位置 */
    const connect = () => {
      const socket = new WebSocket(url);
      socketRef.current = socket;

      socket.onopen = () => {
        retries = 0;
        lastSent.current.at = 0;
      };

      socket.onmessage = (event) => {
        let message;

        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }

        if (message.p !== them) return;
        if (message.t === 'pos') remoteRef.current = { ...mirror(message), facing: message.f + Math.PI };
      };

      socket.onclose = () => {
        socketRef.current = null;
        if (closed) return;
        timer = setTimeout(connect, Math.min(10000, 1000 * 2 ** retries));
        retries += 1;
      };
    };

    connect();

    return () => {
      closed = true;
      clearTimeout(timer);
      socketRef.current?.close();
    };
  }, [battle, matchId, me, opponent]);

  /** 3D 场景每一帧把我的小人交过来：能发、连着、而且该发了（在走且隔了 100 毫秒 / 刚停下或挪了地方 / 2 秒没发）才发 */
  const sendMyState = useCallback((self) => {
    const socket = socketRef.current;
    if (!enabledRef.current || !socket || socket.readyState !== WebSocket.OPEN) return;
    const now = performance.now();
    const last = lastSent.current;
    const moved = Math.abs(self.x - last.x) > 0.01 || Math.abs(self.z - last.z) > 0.01;

    const due = self.moving
      ? now - last.at >= SEND_INTERVAL_MS
      : last.moving || moved || now - last.at >= IDLE_INTERVAL_MS;

    if (!due) return;

    socket.send(
      JSON.stringify({
        t: 'pos',
        x: round2(self.x),
        z: round2(self.z),
        f: round2(self.facing),
        m: self.moving ? 1 : 0,
      }),
    );

    lastSent.current = { at: now, x: self.x, z: self.z, moving: self.moving };
  }, []);

  return { remoteRef, sendMyState };
};

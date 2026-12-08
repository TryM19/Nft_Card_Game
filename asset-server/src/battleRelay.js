/**
 * 战斗页小人走动的实时中转（前端美化第 3 步，10-30）：WebSocket，地址 /ws/battle?room=<对战合约地址>:<对局编号>&player=<玩家地址>。
 *   - 按对局分房间；收到一个人的位置 { t: 'pos', x, z, f 朝向, m 在不在走 } 就转给同一房间里的其他人（加上 p = 是谁）
 *   - 记住每个人最后的位置，新连上的人马上收到房间里其他人的位置；一个人最后一个连接断了，告诉别人 { t: 'leave', p }
 *   - 只影响画面：第一版不验证身份、不上链、不影响胜负（docs/前端美化-进度.md 2.1 节）。拿牌不经过这里，盖牌期前端也不发
 *   - 限制：只接受允许跨域的网页（Origin 要在 CORS_ORIGINS 里），每条消息最多 256 字节，每个连接每秒最多 30 条，每个房间最多 8 个连接
 */
import { WebSocketServer } from 'ws';

export const RELAY_PATH = '/ws/battle';
const MAX_PAYLOAD = 256;
const MAX_PER_SECOND = 30;
const MAX_ROOM_SIZE = 8;
const COORD_LIMIT = 20; // 坐标绝对值的上限（场地半径 6.6，留足余量）
const ROOM_PATTERN = /^0x[0-9a-f]{40}:\d{1,12}$/;
const PLAYER_PATTERN = /^0x[0-9a-f]{40}$/;

/** 一个数是不是有限的、绝对值不超过 limit */
const finiteWithin = (value, limit) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;

/** 检查并整理一条位置消息：字段都对才返回 { t, x, z, f, m }（多余的字段丢掉），否则返回 null */
export const cleanPosition = (message) => {
  if (!message || message.t !== 'pos') return null;
  const { x, z, f, m } = message;
  if (!finiteWithin(x, COORD_LIMIT) || !finiteWithin(z, COORD_LIMIT) || !finiteWithin(f, 1000)) return null;
  return { t: 'pos', x, z, f, m: m ? 1 : 0 };
};

/** 给房间里除了 except 以外、还连着的每个连接发一条消息 */
const broadcast = (room, text, except) => {
  room.sockets.forEach((socket) => {
    if (socket !== except && socket.readyState === socket.OPEN) socket.send(text);
  });
};

/**
 * 把中转挂到 HTTP 服务器上（server.js 和测试调用）。corsOrigins：允许连进来的网页地址。
 * 返回 { rooms, close }：rooms 给测试看房间状态，close() 关掉中转
 */
export const attachBattleRelay = (server, { corsOrigins }) => {
  const rooms = new Map(); // 房间 → { sockets: Set<连接>, last: Map<玩家, 最后一条位置消息> }

  const wss = new WebSocketServer({
    server,
    path: RELAY_PATH,
    maxPayload: MAX_PAYLOAD,
    // 浏览器连 WebSocket 不受跨域限制，这里自己查 Origin：只放行我们自己的前端（没有 Origin 的是脚本，也放行）
    verifyClient: ({ origin }) => !origin || corsOrigins.includes(origin),
  });

  // 有人连上：查房间号和玩家地址 → 进房间 → 先收到别人最后的位置 → 之后转发他的位置、断开时清理
  wss.on('connection', (socket, request) => {
    const url = new URL(request.url, 'http://localhost');
    const key = (url.searchParams.get('room') ?? '').toLowerCase();
    const player = (url.searchParams.get('player') ?? '').toLowerCase();

    if (!ROOM_PATTERN.test(key) || !PLAYER_PATTERN.test(player)) {
      socket.close(1008, 'bad room or player');
      return;
    }

    let room = rooms.get(key);

    if (!room) {
      room = { sockets: new Set(), last: new Map() };
      rooms.set(key, room);
    }

    if (room.sockets.size >= MAX_ROOM_SIZE) {
      socket.close(1013, 'room full');
      return;
    }

    socket.player = player;
    room.sockets.add(socket);

    room.last.forEach((message, who) => {
      if (who !== player) socket.send(JSON.stringify(message));
    });

    // 收到消息：超过每秒上限的丢掉；不是合格的位置消息也丢掉；合格的记下来、转给别人
    let windowStart = Date.now();
    let count = 0;

    socket.on('message', (data) => {
      const now = Date.now();

      if (now - windowStart >= 1000) {
        windowStart = now;
        count = 0;
      }

      count += 1;
      if (count > MAX_PER_SECOND) return;

      let parsed;

      try {
        parsed = JSON.parse(data.toString());
      } catch {
        return;
      }

      const position = cleanPosition(parsed);
      if (!position) return;
      const message = { ...position, p: player };
      room.last.set(player, message);
      broadcast(room, JSON.stringify(message), socket);
    });

    // 断开：移出房间；这个玩家没有别的连接了就告诉别人他走了；房间空了就删掉（记住的位置一起丢掉）
    socket.on('close', () => {
      room.sockets.delete(socket);

      if (room.sockets.size === 0) {
        rooms.delete(key);
        return;
      }

      const stillHere = [...room.sockets].some((other) => other.player === player);

      if (!stillHere) {
        room.last.delete(player);
        broadcast(room, JSON.stringify({ t: 'leave', p: player }));
      }
    });
  });

  return {
    rooms,
    /** 关掉中转：先断开所有连接，再关掉 WebSocket 服务 */
    close: () => new Promise((resolve) => {
      wss.clients.forEach((client) => client.terminate());
      wss.close(() => resolve());
    }),
  };
};

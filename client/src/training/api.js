/**
 * 训练服务的接口（训练场第 6 步，11-06；服务端是 training-server/，设计见 docs/训练场-进度.md）。
 * 训练局不上链：开局、盖牌、认输都发给训练服务，不用钱包签名。地址是 chain/config.js 的 TRAINING_API_URL。
 *
 * 开局时训练服务给一把训练钥匙，存在这个浏览器里（localStorage，键 avaxgods:training:对局编号），
 * 盖牌、认输都要带上它；同时记下开局时选的卡组和对手预设，「再练一局」照原样再开一局。
 */
import { TRAINING_API_URL } from '../chain/config';

const RECORD_PREFIX = 'avaxgods:training:';

/**
 * 发一个请求给训练服务，返回 JSON。失败时抛 Error：message 是训练服务给的中文原因，status 是 HTTP 状态码；
 * 连不上训练服务时写明地址
 */
const request = async (method, path, body) => {
  let res;

  try {
    res = await fetch(`${TRAINING_API_URL}${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error(`连不上训练服务（${TRAINING_API_URL}），请确认它开着`);
  }

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const error = new Error(data.error || `训练服务出错（HTTP ${res.status}）`);
    error.status = res.status;
    throw error;
  }

  return data;
};

/** 对手卡组的预设：[{ id, name, description }] */
export const fetchPresets = async () => (await request('GET', '/api/training/presets')).presets;

/** 读一局训练：{ match, config, log, serverNow }（样子和从链上读出来的一样） */
export const fetchTrainingMatch = (id) => request('GET', `/api/training/matches/${id}`);

/** 盖牌：{ token, round, move }（move 是和链上一样的出牌编码） */
export const commitTrainingMove = (id, body) => request('POST', `/api/training/matches/${id}/commit`, body);

/** 认输 */
export const forfeitTraining = (id, token) => request('POST', `/api/training/matches/${id}/forfeit`, { token });

/** 记下一局训练的钥匙和开局时的选择（存不进浏览器就算了，只是不能替这局出牌） */
const saveTrainingRecord = (id, record) => {
  try {
    localStorage.setItem(`${RECORD_PREFIX}${id}`, JSON.stringify(record));
  } catch {
    /* 无痕模式等存不了 */
  }
};

/** 读一局训练的记录 { token, deck, npcPreset, nickname, avatar, address }；没有是 null */
export const loadTrainingRecord = (id) => {
  try {
    const text = localStorage.getItem(`${RECORD_PREFIX}${id}`);
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
};

/**
 * 开一局训练：deck 是我的 8 个卡种编号，npcPreset 是对手卡组的预设，nickname / avatar / address 可以不填（没连钱包时）。
 * 记下训练钥匙和这些选择，返回对局编号
 */
export const startTraining = async ({ deck, npcPreset, nickname, avatar, address }) => {
  const choice = { deck, npcPreset, nickname, avatar, address };
  const { id, token } = await request('POST', '/api/training/matches', choice);
  saveTrainingRecord(id, { ...choice, token });
  return id;
};

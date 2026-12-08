// Populate a fresh, local Hardhat node. The original Avalanche deployment is a separate network.
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createPublicClient, http, parseAbi, parseEther, toHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { createIpfsClient } from '../../asset-server/src/ipfs.js';

const rpc = new URL(process.env.LOCAL_L1_RPC_URL || 'http://127.0.0.1:18546');
if (!['127.0.0.1', 'localhost', 'local-chain'].includes(rpc.hostname) || rpc.protocol !== 'http:') {
  throw new Error('演示数据只能导入本机 Hardhat 节点。');
}
const client = createPublicClient({ transport: http(rpc.href) });
const metadata = await client.request({ method: 'hardhat_metadata' });
if (Number(metadata.chainId) !== 31337 || await client.getChainId() !== 31337) {
  throw new Error('演示环境要求 Hardhat 的 chainId 为 31337。');
}
const ipfsUrl = process.env.IPFS_API_URL || 'http://127.0.0.1:15001';
const ipfs = createIpfsClient(ipfsUrl);
for (let attempt = 1; ; attempt++) {
  try { await ipfs.version(); break; } catch (error) {
    if (attempt >= 30) throw error;
    await delay(1000);
  }
}
const cards = '0x5FbDB2315678afecb367f032d93F642f64180aa3';
const pool = '0x700b6a60ce7eaaea56f065753d8dcb9653dbad35';
const read = (address, signature, functionName) =>
  client.readContract({ address, abi: parseAbi([signature]), functionName });

// The final action in the existing seed scripts switches the battle to v3.
if (await client.getCode({ address: cards })) {
  const battle = await read(cards, 'function battleContract() view returns (address)', 'battleContract');
  const rules = await read(battle, 'function rules() view returns (address)', 'rules');
  const version = await read(rules, 'function RULES_VERSION() view returns (uint256)', 'RULES_VERSION');
  if (version !== 3n || !(await client.getCode({ address: pool }))) {
    throw new Error('演示链包含未完成的旧部署。若可丢弃本地对局，先 npm run local:down，再 npm run local:up。');
  }
  console.log('本地合约及 v3 规则已就绪，保留现有对局。');
} else {
  const snapshot = await client.request({ method: 'evm_snapshot' });
  try {
    const image = await readFile(new URL('../../client/src/assets/cards/card-fire-person-portrait.webp', import.meta.url));
    const imageCid = await ipfs.add(image, 'fire-person.webp');
    const fireCid = await ipfs.add(Buffer.from(JSON.stringify({ name: '火人', image: `ipfs://${imageCid}` })), 'fire-person.json');
    const env = { ...process.env, LOCAL_L1_RPC_URL: rpc.href, LOCAL_L1_CHAIN_ID: '31337', LOCAL_FIRE_METADATA_CID: fireCid, IPFS_API_URL: ipfsUrl };
    for (const stage of ['setup', 'testdata', 'rules-v2', 'wuxing-cards', 'pool', 'basic-cards']) {
      const script = fileURLToPath(new URL(`local-l1-${stage}.mjs`, import.meta.url));
      execFileSync(process.execPath, [script], { env, stdio: 'inherit' });
    }
  } catch (error) {
    await client.request({ method: 'evm_revert', params: [snapshot] });
    throw error;
  }
}

// The local faucet key is randomly generated on each installation. Only fund this simulated chain.
if (process.env.LOCAL_GAME_FAUCET_KEY) {
  const { address } = privateKeyToAccount(process.env.LOCAL_GAME_FAUCET_KEY);
  if (await client.getBalance({ address }) === 0n) {
    await client.request({ method: 'hardhat_setBalance', params: [address, toHex(parseEther('1000'))] });
  }
}

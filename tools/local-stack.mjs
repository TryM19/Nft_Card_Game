import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const envName = '.env.game-local';
const action = process.argv[2];
if (!['up', 'down', 'logs'].includes(action)) throw new Error('使用 up、down 或 logs');

if (action === 'up') {
  try {
    writeFileSync(new URL('../' + envName, import.meta.url),
      `ADMIN_TOKEN=${randomBytes(32).toString('hex')}\nLOCAL_GAME_FAUCET_KEY=0x${randomBytes(32).toString('hex')}\n`,
      { flag: 'wx', mode: 0o600 });
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
  }
}

const compose = (...args) => {
  const result = spawnSync('docker', [
    'compose', '-p', 'nft-card-local', '--env-file', envName,
    '-f', 'docker-compose.yml', '-f', 'compose.local.yml', ...args,
  ], { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
};

if (action === 'up') {
  compose('up', '-d', '--build', '--wait');
  compose('exec', '-T', 'asset-server', 'node', 'scripts/seed.js');
  console.log('游戏 http://127.0.0.1:18080  |  管理后台 http://127.0.0.1:18081');
} else if (action === 'logs') {
  compose('logs', '--tail', '60', 'local-init', 'asset-server', 'training-server');
} else {
  compose('down');
}

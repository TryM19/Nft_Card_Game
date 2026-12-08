import { existsSync } from 'node:fs';

import hardhatToolboxViem from '@nomicfoundation/hardhat-toolbox-viem';
import { configVariable, defineConfig } from 'hardhat/config';

//* Hardhat 3 has no built-in `.env` support and doesn't bundle `dotenv`.
//* Node's own loader keeps the existing `.env` file working with no extra dependency.
//* `configVariable()` below reads from the environment first, then from the encrypted
//* keystore (`npx hardhat keystore set PRIVATE_KEY`), so `.env` stays optional.
const envFile = new URL('.env', import.meta.url);

if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

//* Notes for deploying the smart contract on your own subnet
//* More info on subnets: https://docs.avax.network/subnets
//* Why deploy on a subnet: https://docs.avax.network/subnets/when-to-use-subnet-vs-c-chain
//* How to deploy on a subnet: https://docs.avax.network/subnets/create-a-local-subnet
//* Transactions on the C-Chain might take 2-10 seconds -> the ones on the subnet will be much faster
//* On C-Chain we're relaying on the Avax token to confirm transactions -> on the subnet we can create our own token
//* You are in complete control over the network and it's inner workings

export default defineConfig({
  //* Hardhat 3 registers plugins declaratively: importing them is not enough.
  plugins: [hardhatToolboxViem],

  solidity: {
    profiles: {
      //* `default` is used by `build`, `test` and `run`. It needs the optimizer: unoptimized,
      //* AVAXGods is 32,938 bytes, over the 24,576-byte EIP-170 limit, so it can't deploy even
      //* in tests. Optimizer alone (18,690 bytes) fits and skips viaIR's slower builds.
      default: {
        compilers: [
          {
            version: '0.8.34',
            settings: {
              //* 0.8.34 默认按 osaka 编译，我们的链（02CardPlayTestChain）不支持 osaka 的 CLZ 指令，
              //* 对战改造起统一按 cancun 编译（10-20 B4 部署的旧卡牌合约当时没用到 CLZ，不受影响）
              evmVersion: 'cancun',
              optimizer: {
                enabled: true,
                runs: 100,
              },
            },
          },
        ],
        overrides: {
          //* 对战测试要在 Solidity 里解开很大的 Match 结构体，不开 viaIR 会「栈太深」编译失败；只对这个文件开
          'test/CardBattle.t.sol': {
            version: '0.8.34',
            settings: {
              evmVersion: 'cancun',
              viaIR: true,
              optimizer: {
                enabled: true,
                runs: 100,
              },
            },
          },
          //* 规则合约 v2（五行玩法）结算时局部变量多，不开 viaIR 会「栈太深」；部署用的 production 本来就开 viaIR，测试也一样
          'contracts/BattleRulesV2.sol': {
            version: '0.8.34',
            settings: {
              evmVersion: 'cancun',
              viaIR: true,
              optimizer: {
                enabled: true,
                runs: 100,
              },
            },
          },
          'test/BattleRulesV2.t.sol': {
            version: '0.8.34',
            settings: {
              evmVersion: 'cancun',
              viaIR: true,
              optimizer: {
                enabled: true,
                runs: 100,
              },
            },
          },
          //* 规则合约 v3（基础卡牌，11-04）在 v2 上改，原因和 v2 一样
          'contracts/BattleRulesV3.sol': {
            version: '0.8.34',
            settings: {
              evmVersion: 'cancun',
              viaIR: true,
              optimizer: {
                enabled: true,
                runs: 100,
              },
            },
          },
          'test/BattleRulesV3.t.sol': {
            version: '0.8.34',
            settings: {
              evmVersion: 'cancun',
              viaIR: true,
              optimizer: {
                enabled: true,
                runs: 100,
              },
            },
          },
        },
      },
      //* `production` is what Hardhat Ignition uses for deployments.
      production: {
        version: '0.8.34',
        settings: {
          evmVersion: 'cancun', //* 原因同上
          viaIR: true,
          optimizer: {
            enabled: true,
            runs: 100,
          },
        },
      },
    },
  },

  //* Ignition 默认每笔交易等 5 个确认。cardsL1 没有交易就不出块，等不到第 5 个块，部署会被拒或卡住。
  //* Avalanche 的块一旦被接受就是最终的（不会回滚），等 1 个确认就够；这是全局设置，Fuji 上部署也一样。
  ignition: {
    requiredConfirmations: 1,
  },

  networks: {
    //* In-process simulated networks used by the tests and by `scripts/send-op-tx.ts`.
    hardhatMainnet: {
      type: 'edr-simulated',
      chainType: 'l1',
    },
    hardhatOp: {
      type: 'edr-simulated',
      chainType: 'op',
    },
    fuji: {
      type: 'http',
      chainType: 'l1',
      url: configVariable('FUJI_RPC_URL', {
        default: 'https://api.avax-test.network/ext/bc/C/rpc',
      }),
      chainId: 43113,
      //* No fixed gasPrice: the tutorial hardcoded 225 gwei (the old C-Chain minimum), now ~1e9x
      //* the market rate -- a 4M-gas deploy would cost ~0.9 AVAX. The default "auto" fills
      //* EIP-1559 fees from the node instead.
      accounts: [configVariable('PRIVATE_KEY')],
    },
    //* 卡牌 NFT 用的独立链 02CardPlayTestChain（Fuji 测试网上的 Avalanche L1），见 docs/L1-创世参数与创建步骤.md。
    //* RPC 默认是本机 Docker 节点（只对本机开放）；节点换地方（比如云服务器）时设环境变量 L1_RPC_URL，不用改这里。
    //* chainId 写在创世配置里，建链后改不了，所以直接写死。部署白名单里只有管理员和 Core，PRIVATE_KEY 对应管理员。
    cardsL1: {
      type: 'http',
      chainType: 'l1',
      url: configVariable('L1_RPC_URL', {
        default: 'http://127.0.0.1:9650/ext/bc/4AvstMu2f8w7WM3LuUdjH5H1KiCQThVtaTJXEF1Mjn51zRan2/rpc',
      }),
      chainId: 20261017,
      accounts: [configVariable('PRIVATE_KEY')],
    },
    // subnet: {
    //   type: 'http',
    //   url: configVariable('NODE_URL'),
    //   chainId: Number(process.env.CHAIN_ID),
    //   accounts: [configVariable('PRIVATE_KEY')],
    // },
  },
});

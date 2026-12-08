import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';

//* Replaces the tutorial's `web3/scripts/deploy.ts`, which used the ethers v5 API
//* (`ethers.getContractFactory` / `.deployed()` / `.address`) via `hardhat run`.
//* Hardhat 3's deployment path is a declarative Ignition module: it builds with the
//* `production` profile automatically, resumes interrupted deployments, and records
//* the deployed addresses under `ignition/deployments/chain-<chainId>/`.

//* AVAXGods builds each token URI as `<baseURI>/<id>.json`, so this must be the bare
//* gateway + CID with no trailing slash.
//* NOTE: the tutorial repo duplicates the gateway prefix here
//* ('.../ipfs/https://gateway.pinata.cloud/ipfs/QmX2ub...') — that's a typo and 404s.
//* The de-duplicated CID below is live: `<uri>/1.json` returns the GRIFFIN card.
const DEFAULT_METADATA_URI =
  'https://gateway.pinata.cloud/ipfs/QmX2ubhtBPtYw75Wrpv6HLb1fhbJqxrnbhDo1RViW3oVoi';

export default buildModule('AvaxGodsModule', (m) => {
  //* Override at deploy time with `--parameters` instead of editing this file:
  //* hardhat ignition deploy ignition/modules/AvaxGods.ts --parameters ./params.json
  const metadataURI = m.getParameter('metadataURI', DEFAULT_METADATA_URI);

  //* Matches `constructor(string memory _metadataURI) ERC1155(_metadataURI)`.
  //* Under OpenZeppelin 5 the constructor must also satisfy Ownable. If you write it
  //* as `Ownable(msg.sender)` this line stays as-is; if you instead take an
  //* `initialOwner` parameter, add `m.getAccount(0)` as a second argument here.
  const avaxGods = m.contract('AVAXGods', [metadataURI]);

  return { avaxGods };
});

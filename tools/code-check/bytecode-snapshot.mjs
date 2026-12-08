// Collect every compiled contract's bytecode (creation + deployed) from web3/artifacts,
// mask the CBOR metadata hash, and write them to one JSON file.
// Usage: node bytecode-snapshot.mjs <artifactsDir> <outFile>
import fs from 'node:fs';
import path from 'node:path';

const [artifactsDir, outFile] = process.argv.slice(2);

// solc appends: a2 64 'ipfs' 58 22 <34 bytes multihash> 64 'solc' 43 <3 bytes version> 00 33
// The 34-byte multihash (1220 + 32 bytes) changes whenever comments / whitespace change.
const METADATA = /a264697066735822[0-9a-f]{68}64736f6c6343[0-9a-f]{6}0033/g;

function maskMetadata(hex) {
  return (hex || '').replace(METADATA, '<metadata>');
}

function walk(dir, out) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const stat = fs.statSync(full);

    if (stat.isDirectory()) {
      walk(full, out);
      continue;
    }

    if (!name.endsWith('.json') || name.endsWith('.dbg.json')) {
      continue;
    }

    let json;
    try {
      json = JSON.parse(fs.readFileSync(full, 'utf8'));
    } catch {
      continue;
    }

    if (typeof json.bytecode !== 'string' || !json.contractName) {
      continue;
    }

    const key = `${json.sourceName || path.relative(artifactsDir, full)}:${json.contractName}`;
    out[key] = {
      bytecode: maskMetadata(json.bytecode),
      deployedBytecode: maskMetadata(json.deployedBytecode),
      abi: JSON.stringify(json.abi),
    };
  }
}

const result = {};
walk(artifactsDir, result);
fs.writeFileSync(outFile, JSON.stringify(result, null, 1));
console.log(`contracts: ${Object.keys(result).length}`);
for (const key of Object.keys(result).sort()) {
  console.log(`  ${key}  creation=${result[key].bytecode.length} deployed=${result[key].deployedBytecode.length}`);
}

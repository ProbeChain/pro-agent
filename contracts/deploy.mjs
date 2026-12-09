#!/usr/bin/env node
// Deploy AgentPact and AgentRegistry (same bytecode on ProbeChain and Base).
//
//   RPC_URL          JSON-RPC of the chain
//   EXPECT_CHAIN_ID  required: refuse to run against any other chain
//   KEY_FILE         path to a file holding the deployer private key (0x + 64 hex). Read by this process only;
//                    never printed. Omit with --dry-run.
//   EXPECT_DEPLOYER  required unless --dry-run: the address the key must correspond to
//   GOVERNOR         required: governor of AgentPact (checksummed). Should be a cold key. The deployer gets no role.
//   ORACLE           optional: price oracle address (defaults to GOVERNOR until an oracle key exists)
//   FEE_RECIPIENT    optional: defaults to GOVERNOR
//   FEE_BPS          optional: default 100 (1%), max 200
//   CHAIN_LIB        path to a module exporting makeRpc, hexToBig, nextNonce, sendLegacy, waitReceipt (legacy-tx helper)
//
//   node contracts/deploy.mjs [--dry-run]
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const env = process.env; const dry = process.argv.includes('--dry-run');
const need = (k) => { if (!env[k]) { console.error(`missing ${k}`); process.exit(64); } return env[k]; };
const lib = await import(need('CHAIN_LIB'));
const require = createRequire(need('CHAIN_LIB'));
const { ethers } = require('ethers');
const art = (n) => JSON.parse(readFileSync(new URL(`../out/${n}.json`, import.meta.url), 'utf8'));
const addr = (k, v) => { if (!ethers.isAddress(v) || ethers.getAddress(v) !== v) { console.error(`${k} must be a checksummed 0x address`); process.exit(64); } return v; };

const governor = addr('GOVERNOR', need('GOVERNOR'));
const oracle = addr('ORACLE', env.ORACLE || governor);
const feeRecipient = addr('FEE_RECIPIENT', env.FEE_RECIPIENT || governor);
const feeBps = Number(env.FEE_BPS || 100); if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 200) { console.error('FEE_BPS 0-200'); process.exit(64); }
const rpc = lib.makeRpc(need('RPC_URL'));
const chainId = lib.hexToBig(await rpc('eth_chainId'));
if (BigInt(need('EXPECT_CHAIN_ID')) !== chainId) { console.error(`chainId ${chainId} != EXPECT_CHAIN_ID`); process.exit(1); }

let wallet = null; let from;
if (!dry) {
  wallet = new ethers.Wallet(readFileSync(need('KEY_FILE'), 'utf8').trim());
  if (wallet.address !== addr('EXPECT_DEPLOYER', need('EXPECT_DEPLOYER'))) { console.error('key does not match EXPECT_DEPLOYER'); process.exit(1); }
  from = wallet.address;
} else from = addr('EXPECT_DEPLOYER', need('EXPECT_DEPLOYER'));

const pact = art('AgentPact'); const reg = art('AgentRegistry');
const jobs = [
  { name: 'AgentPact', art: pact, data: pact.bytecode + ethers.AbiCoder.defaultAbiCoder().encode(['address', 'address', 'address', 'uint16'], [governor, oracle, feeRecipient, feeBps]).slice(2) },
  { name: 'AgentRegistry', art: reg, data: reg.bytecode },
];
const gasPrice = lib.hexToBig(await rpc('eth_gasPrice'));
const bal = lib.hexToBig(await rpc('eth_getBalance', [from, 'latest']));
console.log(`chainId=${chainId} deployer=${from} balance=${ethers.formatEther(bal)} gasPrice=${gasPrice}`);
console.log(`AgentPact args: governor=${governor} oracle=${oracle} feeRecipient=${feeRecipient} feeBps=${feeBps}`);
let total = 0n;
for (const j of jobs) { const est = lib.hexToBig(await rpc('eth_estimateGas', [{ from, data: j.data }])); j.est = est; total += est * gasPrice; console.log(`${j.name}: bytecode ${(j.data.length - 2) / 2} bytes, estimated gas ${est}, ~${ethers.formatEther(est * gasPrice)} at node gas price`); }
console.log(`estimated total ~${ethers.formatEther(total)} (L2 data fees and chain-specific deposits not included)`);
if (dry) { console.log('[dry-run] nothing sent'); process.exit(0); }

for (const j of jobs) {
  const nonce = await lib.nextNonce(rpc, wallet.address);
  const expected = ethers.getCreateAddress({ from: wallet.address, nonce });
  const tx = await lib.sendLegacy(rpc, wallet, { to: null, data: j.data, chainId, nonce });
  console.log(`${j.name}: broadcast tx=${tx.hash}`);
  const rc = await lib.waitReceipt(rpc, tx.hash);
  if (rc.status === '0x0') { console.error(`${j.name}: deployment reverted tx=${tx.hash}`); process.exit(1); }
  // Do not trust the receipt's contractAddress (some chains return another format): read the code at the CREATE address.
  const code = await rpc('eth_getCode', [expected, 'latest']);
  if (!code || code === '0x' || code.length < 100) { console.error(`${j.name}: no code at ${expected}`); process.exit(1); }
  const iface = new ethers.Interface(j.art.abi);
  if (j.name === 'AgentPact') {
    const rd = async (fn) => iface.decodeFunctionResult(fn, await rpc('eth_call', [{ to: expected, data: iface.encodeFunctionData(fn, []) }, 'latest']))[0];
    const g = await rd('governor'); const o = await rd('oracle'); const f = await rd('feeBps');
    if (g !== governor || o !== oracle || Number(f) !== feeBps) { console.error(`${j.name}: on-chain parameters differ from the requested ones`); process.exit(1); }
  }
  console.log(`${j.name}: deployed at ${expected} block=${rc.block} tx=${tx.hash} codeBytes=${(code.length - 2) / 2} (code and parameters verified)`);
}

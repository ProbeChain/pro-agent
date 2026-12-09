const solc = require('solc'); const fs = require('fs'); const path = require('path');
const dir = __dirname;
const sources = {}; for (const f of ['AgentPact.sol', 'AgentRegistry.sol', 'test/MockUSDC.sol']) sources[f] = { content: fs.readFileSync(path.join(dir, f), 'utf8') };
const out = JSON.parse(solc.compile(JSON.stringify({ language: 'Solidity', sources, settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'paris', outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } } })));
let bad = false; for (const e of out.errors || []) { if (e.severity === 'error') bad = true; console.log(e.severity.toUpperCase(), e.formattedMessage.split('\n').slice(0, 4).join(' | ')); }
if (bad) process.exit(1);
fs.mkdirSync(path.join(__dirname, '../out'), { recursive: true });
for (const f of Object.keys(out.contracts)) for (const n of Object.keys(out.contracts[f])) { const c = out.contracts[f][n]; fs.writeFileSync(path.join(__dirname, '../out', n + '.json'), JSON.stringify({ abi: c.abi, bytecode: '0x' + c.evm.bytecode.object })); console.log('compiled', n, (c.evm.bytecode.object.length / 2) + ' bytes'); }

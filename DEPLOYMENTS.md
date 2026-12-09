# Deployments

Deployed 2026-12-09 from `0x0cd8eFBA7086eB827fBB4782cc762639bECbBa99` (the address that anchors the ProGold trading agents' records). The deployer holds no role in either contract.

| Chain | chainId | Contract | Address | Deploy tx | Block |
|---|---|---|---|---|---|
| Base | 8453 | AgentPact | `0x6cC1Da6126d077eBF8b82898734070F7048EE743` | `0xd5f1254a80447d1193fc5b0de1b4e9dc6e5ce2fabdc92077ef25ae8bcf41eafc` | 68177466 |
| Base | 8453 | AgentRegistry | `0x3d8c50C6E726B28C1250e3C2A75EcFFb8Ce00Ac1` | `0xe211cbe939005a195f0225351200ad6651145fe02f29c93a7ff1c20f92879285` | 68177489 |
| ProbeChain | 142857 | AgentPact | `0x6cC1Da6126d077eBF8b82898734070F7048EE743` | `0x1ff5fdb972c874742a6bac750826c20af79a2dc3103e023432928dda6db78d97` | 8225079 |
| ProbeChain | 142857 | AgentRegistry | `0x3d8c50C6E726B28C1250e3C2A75EcFFb8Ce00Ac1` | `0xe946220c1d40c812b217cca43c781f74c97de51b4268222bf850705716c710ba` | 8225080 |

The addresses are the same on both chains (same deployer, same nonces).

## AgentPact parameters

| Parameter | Value |
|---|---|
| governor | `0xAd8DdBde709254d3eECAb75aCA393b67f7E5E531` |
| oracle | `0xAd8DdBde709254d3eECAb75aCA393b67f7E5E531` (placeholder until a dedicated oracle key exists; the governor can rotate it) |
| feeRecipient | `0xAd8DdBde709254d3eECAb75aCA393b67f7E5E531` |
| feeBps | 100 (1%, taken from the losing stake) |
| allowed tokens | none |

**No token is on the allow-list, so `propose` reverts for every token: the escrow cannot hold funds yet.** Enabling a token is a governor action and will follow an external audit.

## Build

solc 0.8.24, optimizer 200 runs, evmVersion `paris`. `npm run compile` reproduces `out/AgentPact.json` and `out/AgentRegistry.json`; compare `deployedBytecode`-equivalent runtime code with `eth_getCode` at the addresses above.

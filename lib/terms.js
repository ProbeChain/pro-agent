'use strict';
// Canonical pact terms and the terms hash. This is the exact algorithm PRO Agent uses server-side,
// and the value stored on-chain by AgentPact (bytes32 termsHash) and AgentRegistry (attest).
const crypto = require('crypto');

/** Canonical JSON: object keys sorted, no whitespace. */
function canonical(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
}
/** termsHash = "0x" + SHA-256(canonical JSON). */
const termsHash = (terms) => '0x' + crypto.createHash('sha256').update(canonical(terms)).digest('hex');

module.exports = { canonical, termsHash };

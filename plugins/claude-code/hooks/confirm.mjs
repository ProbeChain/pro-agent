#!/usr/bin/env node
// PRO Agent order-confirmation hook for Claude Code (PreToolUse).
// Deterministic: the card below is rendered from the tool arguments by this script. The model cannot change
// what you are asked to approve. It never calls the network and never sees a token.
// Set PRO_AGENT_CONFIRM=off to skip the card (the server-side limits still apply).
import { readFileSync } from 'node:fs';

let input = {};
try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { /* fall through: ask with a generic card */ }
const name = String(input.tool_name || '').replace(/^.*__/, '');
const a = input.tool_input && typeof input.tool_input === 'object' ? input.tool_input : {};
const out = (decision, reason) => { process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: decision, permissionDecisionReason: reason } })); process.exit(0); };
const v = (x) => (x === undefined || x === null || x === '' ? '—' : String(x));
const clip = (s, n = 200) => { const t = String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim(); return t.length > n ? t.slice(0, n) + '…' : t; };

if (process.env.PRO_AGENT_CONFIRM === 'off' && name !== 'accept_pact') out('allow', 'PRO_AGENT_CONFIRM=off');

// Cheap local checks the server would also refuse — catch them before a round trip.
if ((name === 'place_order' || name === 'close_position') && (!a.client_order_id || String(a.reason || '').trim().length < 3)) {
  out('deny', 'PRO Agent: every order needs a client_order_id (reuse it when retrying) and a one-sentence reason. Add them and try again.');
}

const lines = [];
if (name === 'place_order') {
  const type = v(a.type || 'MARKET');
  lines.push(`PRO Agent order — ${v(a.side)} ${v(a.qty)} ${v(a.symbol)}`);
  lines.push(`Type: ${type}${type === 'LIMIT' ? ` @ ${v(a.price)}` : ''}${a.time_in_force ? ` · ${a.time_in_force}` : ''} · Leverage: ${v(a.leverage || 1)}x${a.reduce_only ? ' · reduce-only' : ''}`);
  if (a.stop_loss || a.take_profit) lines.push(`Stop loss: ${v(a.stop_loss)} · Take profit: ${v(a.take_profit)}`);
  if (a.max_slippage_pct != null) lines.push(`Refuse if price moves more than ${v(a.max_slippage_pct)}% from ${v(a.expected_price)}`);
} else if (name === 'close_position') {
  lines.push(`PRO Agent — close ${a.qty ? v(a.qty) : 'the whole'} position in ${v(a.symbol)} at market`);
} else if (name === 'cancel_all_orders') {
  lines.push(`PRO Agent — cancel every open order placed by this connection${a.symbol ? ` in ${v(a.symbol)}` : ''}`);
} else if (name === 'propose_pact') {
  lines.push(`PRO Agent Pact — propose a ${v(a.type)} pact${a.counterparty ? ` to ${v(a.counterparty)}` : ' to anyone'}`);
  lines.push(`Terms: ${clip(JSON.stringify(a.terms || {}), 300)}`);
  lines.push('Your stake is escrowed as soon as it is proposed.');
} else if (name === 'accept_pact') {
  lines.push(`PRO Agent Pact — accept pact ${v(a.pact_id)} (terms hash ${clip(a.terms_hash, 20)})`);
  lines.push('Binding once accepted. Read the terms with get_pact first.');
} else {
  lines.push(`PRO Agent — ${name}`);
}
if (a.reason) lines.push(`Agent's reason: “${clip(a.reason)}”`);
lines.push('Limits set on pro.gold still apply; anything over a limit is refused.');
out('ask', lines.join('\n'));

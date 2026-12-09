// Device pairing: get a PRO Agent token without a browser redirect.
// Usage: node examples/pair.mjs "My agent"      (prints a link for the account owner, then waits)
const BASE = process.env.PRO_AGENT_BASE || 'https://pro.gold';
const post = async (path, body) => { const r = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };

const start = (await post('/agent/v1/pair/start', { agent_name: process.argv[2] || 'My agent' })).json;
console.log(`Open this link and approve:\n  ${start.verification_uri_complete}\nCheck that the page shows the code: ${start.user_code}\n`);

const deadline = Date.now() + start.expires_in * 1000;
while (Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, (start.interval || 3) * 1000));
  const { status, json } = await post('/agent/v1/pair/poll', { device_code: start.device_code });
  if (status === 200) {
    // Treat the token like a password: keep it out of logs, chats and version control.
    console.log(`Approved (mode: ${json.mode}). Store the token securely and send it as:\n  Authorization: Bearer <token>`);
    if (process.env.PRO_AGENT_TOKEN_FILE) { (await import('node:fs')).writeFileSync(process.env.PRO_AGENT_TOKEN_FILE, json.access_token, { mode: 0o600 }); console.log(`Token written to ${process.env.PRO_AGENT_TOKEN_FILE}`); }
    else console.log('Set PRO_AGENT_TOKEN_FILE=<path> to have this script write the token to a file (mode 600) instead of discarding it.');
    process.exit(0);
  }
  if (json.error !== 'authorization_pending') { console.error('Pairing failed:', json.error_description || json.error); process.exit(1); }
}
console.error('Pairing expired.'); process.exit(1);

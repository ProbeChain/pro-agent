#!/usr/bin/env node
// Regenerate everything that describes the server's tools from the live server, so the repo never drifts from it:
//   skills/pro-agent/SKILL.md, plugins/claude-code/skills/*, docs/tools.json, docs/tools.md
// Usage: node scripts/sync.mjs [https://pro.gold]
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const base = (process.argv[2] || 'https://pro.gold').replace(/\/$/, '');
const put = (rel, text) => { const f = join(root, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text.endsWith('\n') ? text : text + '\n'); console.log('wrote', rel); };
const get = async (p) => { const r = await fetch(base + p); if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`); return r; };
let id = 0;
const rpc = async (method, params) => { const r = await fetch(base + '/agent/mcp/public', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) }); const j = await r.json(); if (j.error) throw new Error(method + ': ' + j.error.message); return j.result; };

const skill = await (await get('/agent/skill.md')).text();
put('skills/pro-agent/SKILL.md', skill);
put('plugins/claude-code/skills/pro-agent/SKILL.md', skill);

const tools = await (await get('/agent/tools.json')).json();
put('docs/tools.json', JSON.stringify(tools, null, 2));
const pub = new Set((await rpc('tools/list', {})).tools.map((t) => t.name));
const md = ['# Tools', '', `Generated from ${base}/agent/tools.json by \`scripts/sync.mjs\`. \`*\` = required. **public** = works without sign-in.`, ''];
for (const { function: f } of tools.tools) {
  md.push(`## ${f.name}${pub.has(f.name) ? ' · public' : ''}`, '', f.description, '');
  const props = Object.entries((f.parameters && f.parameters.properties) || {}); const req = new Set((f.parameters && f.parameters.required) || []);
  if (props.length) { md.push('| Parameter | Type | Description |', '|---|---|---|'); for (const [k, p] of props) md.push(`| \`${k}\`${req.has(k) ? ' *' : ''} | ${p.enum ? p.enum.map((e) => '`' + e + '`').join(' / ') : p.type || 'object'} | ${String(p.description || '').replace(/\|/g, '\\|')} |`); md.push(''); }
}
put('docs/tools.md', md.join('\n'));

// Platform skills → one Claude Code skill each (progressive disclosure: only the description is loaded until needed)
rmSync(join(root, 'plugins/claude-code/skills'), { recursive: true, force: true });
put('plugins/claude-code/skills/pro-agent/SKILL.md', skill);
const list = (await rpc('tools/call', { name: 'list_skills', arguments: {} })).structuredContent.skills.filter((s) => s.source === 'platform');
for (const s of list) {
  const k = (await rpc('tools/call', { name: 'get_skill', arguments: { slug: s.slug } })).structuredContent;
  put(`plugins/claude-code/skills/${s.slug}/SKILL.md`, `---\nname: ${s.slug}\ndescription: "ProGold / PRO Agent — ${s.title}. ${s.description.replace(/"/g, "'")}"\n---\n\n# ${s.title}\n\n${k.body}\n`);
}
console.log(`synced ${tools.tools.length} tools and ${list.length} skills from ${base}`);

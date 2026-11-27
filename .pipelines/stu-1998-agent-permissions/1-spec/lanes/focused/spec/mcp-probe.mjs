// Drives `studio mcp` over stdio: lists the destructive tools' annotations, then
// calls the tools given as JSON on argv[3] in order and prints each result.
import { spawn } from 'node:child_process';
import readline from 'node:readline';

const main = process.argv[2];
const calls = JSON.parse(process.argv[3] ?? '[]');
const child = spawn(process.execPath, [main, 'mcp'], { stdio: ['pipe', 'pipe', 'inherit'] });
const rl = readline.createInterface({ input: child.stdout });
let id = 0;
const waiting = new Map();
rl.on('line', (line) => {
  let msg; try { msg = JSON.parse(line); } catch { return; }
  if (msg.id !== undefined && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
});
const send = (method, params) => new Promise((resolve) => { const i = ++id; waiting.set(i, resolve); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: i, method, params }) + '\n'); });
const notify = (method, params) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');

await send('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'probe', version: '1' } });
notify('notifications/initialized', {});
const list = await send('tools/list', {});
const names = ['site_delete','preview_delete','site_push','site_pull','site_import','wp_cli','wpcom_request'];
for (const t of list.result.tools.filter((t) => names.includes(t.name))) {
  console.log('TOOL', t.name, JSON.stringify(t.annotations));
}
for (const [name, args] of calls) {
  const started = Date.now();
  const r = await send('tools/call', { name, arguments: args });
  console.log('CALL', name, JSON.stringify(args), `${Date.now()-started}ms`);
  console.log('RESULT', JSON.stringify(r.result ?? r.error).slice(0, 1500));
}
child.kill();
process.exit(0);

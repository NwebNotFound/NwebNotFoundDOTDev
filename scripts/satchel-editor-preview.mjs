import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { catalog } from './fixtures/satchel-editor.mjs';

const routes = new Map([
  ['/', ['src/satchel-editor/index.html', 'text/html']],
  ['/editor/main.mjs', ['src/satchel-editor/main.mjs', 'text/javascript']],
  ['/editor/model.mjs', ['src/satchel-editor/model.mjs', 'text/javascript']],
  ['/editor/style.css', ['src/satchel-editor/style.css', 'text/css']],
  ['/fixtures/satchel-editor.mjs', ['scripts/fixtures/satchel-editor.mjs', 'text/javascript']],
  ['/design/minecraft.css', ['public/design/minecraft.css', 'text/css']],
  ['/mc/ds.css', ['public/mc/ds.css', 'text/css']],
  ['/mc/fonts/Monocraft.woff2', ['public/mc/fonts/Monocraft.woff2', 'font/woff2']],
  ['/mc/fonts/Monocraft-Bold.woff2', ['public/mc/fonts/Monocraft-Bold.woff2', 'font/woff2']],
  ...[...new Set(['grass_block', 'diamond_pickaxe', ...catalog.map(item => item.material)])].map(material =>
    ['/icons/' + material + '.png', ['scripts/fixtures/satchel-icons/' + material + '.png', 'image/png']]),
]);
const root = new URL('../', import.meta.url);

const server = createServer(async (req, res) => {
  const path = req.url.split('?', 1)[0];
  const entry = routes.get(path);
  if (!entry || req.method !== 'GET') {
    res.writeHead(404).end();
    return;
  }
  const [file, type] = entry;
  let bytes;
  try {
    bytes = await readFile(new URL(file, root));
  } catch {
    res.writeHead(500).end();
    return;
  }
  res.writeHead(200, {
    'content-type': type + (type.startsWith('text/') ? '; charset=utf-8' : ''),
    'cache-control': 'no-store',
    'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self'; form-action 'none'; frame-ancestors 'none'",
    'x-content-type-options': 'nosniff',
  }).end(bytes);
});
const checking = process.argv.includes('--check');
const previewPort = 8796;
server.listen(checking ? 0 : previewPort, '127.0.0.1');
try {
  await once(server, 'listening');
} catch (error) {
  if (error.code !== 'EADDRINUSE') throw error;
  console.error('Port ' + previewPort + ' is in use. Close the other preview before restarting.');
  process.exit(1);
}
const url = 'http://127.0.0.1:' + server.address().port;
if (checking) {
  const run = spawn(process.env.PYTHON || 'python3', ['scripts/satchel-editor-ui.py', url], {
    cwd: fileURLToPath(root),
    env: { ...process.env, PYTHONIOENCODING: 'utf-8', SATCHEL_NODE: process.execPath },
    stdio: 'inherit',
  });
  try {
    const [code] = await once(run, 'exit');
    process.exitCode = code ?? 1;
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    server.close();
  }
} else {
  console.log(url);
}

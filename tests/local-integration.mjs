import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.PASTE_TEST_PORT ?? 8792);
const base = `http://127.0.0.1:${port}`;
const persistPath = mkdtempSync(join(tmpdir(), 'paste-blood-workers-'));
const server = spawn('node_modules/.bin/wrangler', ['dev', '--port', String(port), '--persist-to', persistPath], {
  stdio: ['ignore', 'pipe', 'pipe'],
  env: process.env,
});
let logs = '';
server.stdout.setEncoding('utf8').on('data', (chunk) => { logs += chunk; });
server.stderr.setEncoding('utf8').on('data', (chunk) => { logs += chunk; });

async function waitUntilReady() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (server.exitCode !== null) throw new Error(`Wrangler exited early:\n${logs}`);
    try {
      const response = await fetch(`${base}/`);
      if (response.ok) return;
    } catch {}
    await delay(250);
  }
  throw new Error(`Wrangler did not become ready:\n${logs}`);
}

try {
  await waitUntilReady();
  const home = await fetch(`${base}/`);
  const html = await home.text();
  assert.equal(home.status, 200);
  assert.match(html, /Say it plainly\./);
  assert.equal((await fetch(`${base}/style.css`)).status, 200);
  assert.equal((await fetch(`${base}/app.js`)).status, 200);

  const text = 'local workerd\n世界 <script>alert("not markup")</script>\n🪴';
  const createStarted = performance.now();
  const create = await fetch(`${base}/documents`, {
    method: 'POST',
    headers: { 'content-type': 'text/plain; charset=utf-8' },
    body: text,
  });
  const { key } = await create.json();
  const createMs = performance.now() - createStarted;
  assert.equal(create.status, 201);
  assert.match(key, /^[0-9a-f]{32}$/);

  const document = await fetch(`${base}/documents/${key}`);
  assert.equal(document.status, 200);
  assert.equal(await document.text(), text);
  const raw = await fetch(`${base}/raw/${key}`);
  assert.equal(raw.status, 200);
  assert.equal(await raw.text(), text);
  assert.equal(raw.headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.equal(raw.headers.get('x-content-type-options'), 'nosniff');
  const readSamples = [];
  for (let i = 0; i < 15; i += 1) {
    const started = performance.now();
    await fetch(`${base}/documents/${key}`);
    readSamples.push(performance.now() - started);
  }
  readSamples.sort((a, b) => a - b);

  const permalink = await fetch(`${base}/${key}`);
  assert.equal(permalink.status, 200);
  assert.match(await permalink.text(), /Say it plainly\./);

  const chunkedOverLimit = () => new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(180000));
      controller.enqueue(new Uint8Array(100000));
      controller.close();
    },
  });
  const concurrentLarge = await Promise.all(Array.from({ length: 12 }, () =>
    fetch(`${base}/documents`, { method: 'POST', body: chunkedOverLimit(), duplex: 'half' })));
  assert.ok(concurrentLarge.every((response) => response.status === 413));

  const concurrent = await Promise.all(Array.from({ length: 24 }, (_, i) =>
    fetch(`${base}/documents`, { method: 'POST', body: `parallel-${i}` }).then(async (response) => ({ response, data: await response.json() }))));
  assert.ok(concurrent.every(({ response }) => response.status === 201));
  const keys = concurrent.map(({ data }) => data.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok((await Promise.all(keys.map(async (id, i) =>
    (await (await fetch(`${base}/documents/${id}`)).text()) === `parallel-${i}`))).every(Boolean));

  const tooLarge = await fetch(`${base}/documents`, { method: 'POST', body: 'x'.repeat(262145) });
  assert.equal(tooLarge.status, 413);
  const atLimit = await fetch(`${base}/documents`, { method: 'POST', body: 'x'.repeat(262144) });
  assert.equal(atLimit.status, 201);
  const streamedLarge = await fetch(`${base}/documents`, {
    method: 'POST',
    body: new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(262145)); controller.close(); } }),
    duplex: 'half',
  });
  assert.equal(streamedLarge.status, 413);
  assert.equal((await fetch(`${base}/documents/not-a-key`)).status, 404);
  assert.equal((await fetch(`${base}/documents`)).status, 405);
  assert.equal((await fetch(`${base}/raw/${key}`, { method: 'POST' })).status, 405);

  let stored = 26;
  let batchNumber = 0;
  while (stored < 1024) {
    const batchSize = Math.min(40, 1024 - stored);
    const results = await Promise.all(Array.from({ length: batchSize }, (_, i) =>
      fetch(`${base}/documents`, { method: 'POST', body: `capacity-${batchNumber}-${i}` })));
    assert.ok(results.every((response) => response.status === 201));
    stored += batchSize;
    batchNumber += 1;
  }
  const atCapacity = await fetch(`${base}/documents`, { method: 'POST', body: 'capacity reached' });
  assert.equal(atCapacity.status, 507);

  console.log(`local workerd integration passed (create/read/raw/permalink, concurrency, streaming bounds, routing); ` +
    `1,024-paste cap; POST ${createMs.toFixed(1)} ms, warm GET median ${readSamples[7].toFixed(1)} ms`);
} finally {
  if (server.exitCode === null) {
    server.kill('SIGINT');
    await new Promise((resolve) => server.once('exit', resolve));
  }
  rmSync(persistPath, { recursive: true, force: true });
}

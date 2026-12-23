import worker from './build/worker.js';

function newKey() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

const maxBytes = 256 * 1024;

async function readBoundedBody(request) {
  const length = request.headers.get('content-length');
  if (length !== null && /^\d+$/.test(length) && Number(length) > maxBytes) return null;
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const body = new Uint8Array(maxBytes);
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    body.set(value, total - value.byteLength);
  }
  return body.subarray(0, total);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === 'POST' && url.pathname === '/documents') {
      const body = await readBoundedBody(request);
      if (body === null) {
        return new Response('{"error":"Paste is larger than 256 KiB."}', {
          status: 413,
          headers: {
            'content-type': 'application/json',
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
          },
        });
      }
      const headers = new Headers(request.headers);
      headers.set('x-paste-key', newKey());
      return worker.fetch(new Request(request, { headers, body }), env, ctx);
    }
    if (request.method === 'GET' && (url.pathname === '/style.css' || url.pathname === '/app.js')) {
      return env.ASSETS.fetch(request);
    }
    if (request.method === 'GET' && /^\/[0-9a-f]{32}$/.test(url.pathname)) {
      url.pathname = `/paste${url.pathname}`;
      return worker.fetch(new Request(url, request), env, ctx);
    }
    return worker.fetch(request, env, ctx);
  },
};

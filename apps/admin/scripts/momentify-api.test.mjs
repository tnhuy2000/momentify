import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError, buildApiUrl, readApiJson } from '../src/lib/momentify-api/transport.ts';

const base = 'http://localhost:4000/api/v1';

test('keeps the configured version prefix with and without trailing slash', () => {
  for (const input of [base, base + '/']) {
    assert.equal(buildApiUrl(input, 'public/themes').href, base + '/public/themes');
  }
});

test('encodes the query and omits undefined values', () => {
  const url = buildApiUrl(base, 'public/themes', { search: 'ảnh & lễ', page: 1, skip: undefined });
  assert.equal(url.searchParams.get('search'), 'ảnh & lễ');
  assert.equal(url.searchParams.get('page'), '1');
  assert.equal(url.searchParams.has('skip'), false);
});

test('rejects invalid configuration and embedded credentials', () => {
  for (const input of [undefined, '', 'ftp://example.com/api', 'https://user:secret@example.com/api',
    'https://example.com/api?token=secret', 'https://example.com/api#fragment', ' https://example.com']) {
    assert.throws(() => buildApiUrl(input, 'public/themes'), (e) => e instanceof ApiError && e.code === 'CONFIG');
  }
});

test('rejects absolute URLs, traversal and ambiguous route paths', () => {
  for (const path of ['', '/public/themes', '//evil.example', 'https://evil.example', '../admin',
    'public/../admin', 'public/%2e%2e/admin', 'public\\themes', 'public/themes?x=1',
    'public/themes#fragment', 'public//themes', 'public/themes\n']) {
    assert.throws(() => buildApiUrl(base, path), (e) => e instanceof ApiError && e.code === 'CONFIG');
  }
});

test('sends GET with no-store, no browser credentials and bounded request timeout', async () => {
  let calls = 0;
  const result = await readApiJson(base, 'public/themes', {
    query: { limit: 1 },
    fetcher: async (url, init) => {
      calls++;
      assert.equal(url.href, base + '/public/themes?limit=1');
      assert.equal(init.method, 'GET');
      assert.equal(init.cache, 'no-store');
      assert.equal(init.redirect, 'error');
      assert.equal(init.signal instanceof AbortSignal, true);
      assert.equal(new Headers(init.headers).has('Authorization'), false);
      assert.equal(new Headers(init.headers).has('Cookie'), false);
      return Response.json({ items: [] });
    },
  });
  assert.equal(calls, 1);
  assert.deepEqual(result, { status: 200, data: { items: [] } });
});

test('safe HTTP errors do not expose the backend response body', async () => {
  await assert.rejects(
    readApiJson(base, 'public/themes', {
      fetcher: async () => new Response('sensitive backend stack', { status: 404 }),
    }),
    (e) => e instanceof ApiError && e.code === 'HTTP' && e.status === 404 && !e.message.includes('sensitive'),
  );
});

test('rejects HTML and malformed JSON', async () => {
  for (const response of [
    new Response('<html>Not API</html>', { headers: { 'content-type': 'text/html' } }),
    new Response('invalid JSON', { headers: { 'content-type': 'application/json' } }),
  ]) {
    await assert.rejects(
      readApiJson(base, 'public/themes', { fetcher: async () => response }),
      (e) => e instanceof ApiError && e.code === 'INVALID_RESPONSE',
    );
  }
});

test('supports application/problem+json and returns data as unknown', async () => {
  const result = await readApiJson(base, 'public/themes', {
    fetcher: async () => new Response('{"items":[]}', { headers: { 'content-type': 'application/problem+json' } }),
  });
  assert.deepEqual(result.data, { items: [] });
});

test('maps rejected fetch and timeout to safe NETWORK errors', async () => {
  for (const error of [new Error('private backend URL'), new DOMException('timeout', 'TimeoutError')]) {
    await assert.rejects(
      readApiJson(base, 'public/themes', { fetcher: async () => { throw error; } }),
      (e) => e instanceof ApiError && e.code === 'NETWORK' && !e.message.includes('private backend URL'),
    );
  }
});

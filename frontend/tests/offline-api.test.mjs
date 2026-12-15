import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('cached household and weather remain available offline, then edits sync', async () => {
  const storage = new Map();
  globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  };
  globalThis.window = { dispatchEvent() {} };
  globalThis.navigator = { onLine: true };
  storage.set('prepnest-session-v1', JSON.stringify({ token: 'access', refreshToken: 'refresh', user: { id: 'resident-1', name: 'Test Resident' } }));
  const calls = [];
  let serverMembers = 2;
  globalThis.fetch = async (url, options) => {
    calls.push({ url, ...options });
    const path = new URL(url, 'http://localhost').pathname;
    if (path.endsWith('/household') && options.method === 'PUT') serverMembers = JSON.parse(options.body).members;
    const data = path.endsWith('/household')
      ? { areaId: 'area-1', members: serverMembers, profileComplete: true }
      : { status: 'bulletin_available', source: 'PAGASA', checkedAt: '2026-12-15T00:00:00Z' };
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ data }) };
  };
  const source = (await readFile(new URL('../src/lib/api.js', import.meta.url), 'utf8'))
    .replaceAll('import.meta.env', "({ VITE_API_BASE_URL: '/api/v1' })");
  const { api, getSyncState, syncPending } = await import(`data:text/javascript,${encodeURIComponent(source)}`);
  assert.equal((await api.getHousehold('access')).members, 2);
  await api.getOfficialWarnings('access');
  navigator.onLine = false;
  assert.equal((await api.getHousehold('access')).members, 2);
  assert.equal((await api.getOfficialWarnings('access'))._offlineCached, true);
  assert.equal((await api.saveHousehold('access', { areaId: 'area-1', members: 4 })).members, 4);
  assert.equal(getSyncState().pending, 1);
  assert.equal((await api.getHousehold('access')).members, 4);
  navigator.onLine = true;
  await syncPending();
  assert.equal(getSyncState().pending, 0);
  assert.equal(calls.filter((call) => call.method === 'PUT').length, 1);
  assert.equal((await api.getHousehold('access')).members, 4);
});

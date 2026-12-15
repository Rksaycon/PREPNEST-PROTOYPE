const configuredBase = import.meta.env.VITE_API_BASE_URL || '/api/v1';
export const API_BASE_URL = configuredBase.replace(/\/+$/, '');
const SESSION_KEY = 'prepnest-session-v1';
const CACHE_PREFIX = 'prepnest-offline-v1:';
const QUEUE_KEY = 'prepnest-offline-queue-v1';
const writableOffline = new Set(['/household', '/food-stock', '/emergency-plan']);

const readJson = (key, fallback = null) => {
  try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; }
  catch { return fallback; }
};
const savedSession = () => readJson(SESSION_KEY);
const userId = () => savedSession()?.user?.id || 'public';
const cacheKey = (path, id = userId()) => `${CACHE_PREFIX}${id}:${path}`;
const readCache = (path, id) => readJson(cacheKey(path, id));
const writeCache = (path, value, id) => localStorage.setItem(cacheKey(path, id), JSON.stringify({ value, savedAt: new Date().toISOString() }));
const readQueue = () => readJson(QUEUE_KEY, []);
const writeQueue = (queue) => { localStorage.setItem(QUEUE_KEY, JSON.stringify(queue)); window.dispatchEvent(new Event('prepnest-sync')); };
export const getSyncState = () => ({ online: navigator.onLine, pending: readQueue().filter((item) => item.userId === userId()).length });
export const getCachedAt = (path, scoped = true) => readCache(path, scoped ? userId() : 'public')?.savedAt || null;
export const getCached = (path, scoped = true) => readCache(path, scoped ? userId() : 'public')?.value || null;

function queueWrite(path, method, body) {
  const id = userId();
  const queue = readQueue().filter((item) => !(item.userId === id && item.path === path));
  queue.push({ userId: id, path, method, body });
  writeQueue(queue);
  let value = body;
  if (path === '/household') {
    const previous = readCache(path, id)?.value || {};
    const areas = readCache('/areas', 'public')?.value || [];
    value = { ...previous, ...body, areaName: areas.find((area) => area.id === body.areaId)?.name || previous.areaName, profileComplete: true };
    const food = readCache('/food-stock', id)?.value;
    if (food) writeCache('/food-stock', { ...food, members: body.members }, id);
  } else if (path === '/food-stock') {
    value = { members: readCache('/household', id)?.value?.members || readCache(path, id)?.value?.members || 1, items: body.items };
  } else if (path === '/emergency-plan') {
    value = { ...body, updatedAt: new Date().toISOString() };
  }
  writeCache(path, value, id);
  return value;
}

function cachedValue(path, cached) {
  if (path.startsWith('/official-warnings')) return { ...cached.value, _offlineCached: true, _cachedAt: cached.savedAt };
  return cached.value;
}

async function send(path, { token, method = 'GET', body, signal } = {}, retried = false) {
  const session = savedSession();
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${session?.token || token}`;
  let payload = body;
  if (body !== undefined && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let response;
  try { response = await fetch(`${API_BASE_URL}${path}`, { method, headers, body: payload, signal }); }
  catch (error) {
    if (error.name === 'AbortError') throw error;
    const offline = new Error('The server is unreachable. Your saved information is available on this device.');
    offline.offline = true;
    throw offline;
  }
  if (response.status === 401 && token && !retried && session?.refreshToken) {
    const renewal = await send('/auth/refresh', { method: 'POST', body: { refreshToken: session.refreshToken }, signal }, true);
    const updated = { ...session, token: renewal.accessToken, user: renewal.user || session.user };
    localStorage.setItem(SESSION_KEY, JSON.stringify(updated));
    window.dispatchEvent(new Event('prepnest-sync'));
    return send(path, { token: updated.token, method, body, signal }, true);
  }
  if (response.status === 204) return null;
  const contentType = response.headers.get('content-type') || '';
  const result = contentType.includes('application/json') ? await response.json() : { error: { message: await response.text() } };
  if (!response.ok) {
    const error = new Error(result?.error?.message || `Request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return result?.data ?? result;
}

export async function syncPending() {
  if (!navigator.onLine) { window.dispatchEvent(new Event('prepnest-sync')); return; }
  const id = userId();
  if (id === 'public') return;
  for (const item of readQueue().filter((entry) => entry.userId === id)) {
    const session = savedSession();
    if (!session?.token) return;
    try {
      const result = await send(item.path, { token: session.token, method: item.method, body: item.body });
      writeCache(item.path, result, id);
      if (item.path === '/household') {
        const food = readCache('/food-stock', id)?.value;
        if (food) writeCache('/food-stock', { ...food, members: result.members }, id);
      }
      writeQueue(readQueue().filter((entry) => !(entry.userId === id && entry.path === item.path && JSON.stringify(entry.body) === JSON.stringify(item.body))));
    } catch { window.dispatchEvent(new Event('prepnest-sync')); return; }
  }
}

async function request(path, { token, method = 'GET', body, signal } = {}) {
  const id = token && !path.startsWith('/official-warnings') ? userId() : 'public';
  const cached = path.startsWith('/auth/') ? null : readCache(path, id);
  const pending = readQueue().some((item) => item.userId === id && item.path === path);
  if (method === 'GET' && pending && cached) return cachedValue(path, cached);
  if (!navigator.onLine && method === 'GET' && cached) return cachedValue(path, cached);
  if (!navigator.onLine && method === 'GET' && path.startsWith('/official-warnings')) return { status: 'unavailable', source: 'PAGASA', error: 'No bulletin was saved on this device. Connect to refresh weather.' };
  if (!navigator.onLine && method === 'PUT' && writableOffline.has(path)) return queueWrite(path, method, body);
  try {
    const result = await send(path, { token, method, body, signal });
    if ((method === 'GET' && !path.startsWith('/auth/')) || method === 'PUT') writeCache(path, result, id);
    if (method === 'PUT') writeQueue(readQueue().filter((item) => !(item.userId === id && item.path === path)));
    return result;
  } catch (error) {
    if (!error.offline && error.status !== 401 && !(error.status >= 500)) throw error;
    if (method === 'GET' && cached) return cachedValue(path, cached);
    if (method === 'GET' && path.startsWith('/official-warnings')) return { status: 'unavailable', source: 'PAGASA', error: 'Weather could not be refreshed. Connect to check the latest bulletin.' };
    if (method === 'PUT' && writableOffline.has(path)) return queueWrite(path, method, body);
    throw error;
  }
}

const query = (values = {}) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
};

export async function fetchHazardImage(id, token) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}/hazards/${encodeURIComponent(id)}/image`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    throw new Error('Could not load this report photo.');
  }
  if (!response.ok) throw new Error('Report photo is unavailable.');
  return URL.createObjectURL(await response.blob());
}

export const api = {
  request,
  health: () => request('/health'),
  getAreas: () => request('/areas'),
  login: (body) => request('/auth/login', { method: 'POST', body }),
  register: (body) => request('/auth/register', { method: 'POST', body }),
  upgradeSession: (token) => request('/auth/upgrade-session', { token, method: 'POST' }),
  me: (token) => request('/auth/me', { token }),
  getHousehold: (token) => request('/household', { token }),
  saveHousehold: (token, body) => request('/household', { token, method: 'PUT', body }),
  getFoodStock: (token) => request('/food-stock', { token }),
  saveFoodStock: (token, body) => request('/food-stock', { token, method: 'PUT', body }),
  getOfficialWarnings: (token, region) => request(`/official-warnings${query({ region })}`, { token }),
  getChecklist: (token) => request('/household/checklist', { token }),
  updateChecklist: (token, supplyItemId, body) => request(`/household/checklist/${encodeURIComponent(supplyItemId)}`, { token, method: 'PATCH', body }),
  getHazards: (token, params = {}) => request(`/hazards${query({ limit: 100, ...params })}`, { token }),
  createHazard: (token, formData) => request('/hazards', { token, method: 'POST', body: formData }),
  getHazard: (token, id) => request(`/hazards/${encodeURIComponent(id)}`, { token }),
  getHazardReviews: (token, id) => request(`/hazards/${encodeURIComponent(id)}/reviews`, { token }),
  reviewHazard: (token, id, body) => request(`/hazards/${encodeURIComponent(id)}/review`, { token, method: 'PATCH', body }),
  getAlerts: (token, params = {}) => request(`/alerts${query({ limit: 100, ...params })}`, { token }),
  createAlert: (token, body) => request('/alerts', { token, method: 'POST', body }),
  updateAlert: (token, id, body) => request(`/alerts/${encodeURIComponent(id)}`, { token, method: 'PATCH', body }),
  deleteAlert: (token, id) => request(`/alerts/${encodeURIComponent(id)}`, { token, method: 'DELETE' }),
  getDirectory: (token, areaId) => request(`/directory${query({ areaId })}`, { token }),
  getAdminSummary: (token, areaId) => request(`/admin/summary${query({ areaId })}`, { token }),
  getAdminAreas: (token) => request('/admin/areas', { token }),
  createArea: (token, body) => request('/admin/areas', { token, method: 'POST', body }),
  updateArea: (token, id, body) => request(`/admin/areas/${encodeURIComponent(id)}`, { token, method: 'PATCH', body }),
  deleteArea: (token, id) => request(`/admin/areas/${encodeURIComponent(id)}`, { token, method: 'DELETE' }),
  getSupplyItems: (token) => request(`/admin/supply-items${query({ limit: 100 })}`, { token }),
  createSupplyItem: (token, body) => request('/admin/supply-items', { token, method: 'POST', body }),
  updateSupplyItem: (token, id, body) => request(`/admin/supply-items/${encodeURIComponent(id)}`, { token, method: 'PATCH', body }),
  deleteSupplyItem: (token, id) => request(`/admin/supply-items/${encodeURIComponent(id)}`, { token, method: 'DELETE' }),
  createCenter: (token, body) => request('/admin/centers', { token, method: 'POST', body }),
  updateCenter: (token, id, body) => request(`/admin/centers/${encodeURIComponent(id)}`, { token, method: 'PATCH', body }),
  deleteCenter: (token, id) => request(`/admin/centers/${encodeURIComponent(id)}`, { token, method: 'DELETE' }),
  createContact: (token, body) => request('/admin/contacts', { token, method: 'POST', body }),
  updateContact: (token, id, body) => request(`/admin/contacts/${encodeURIComponent(id)}`, { token, method: 'PATCH', body }),
  deleteContact: (token, id) => request(`/admin/contacts/${encodeURIComponent(id)}`, { token, method: 'DELETE' }),
  getUsers: (token) => request(`/admin/users${query({ limit: 100 })}`, { token }),
  updateUser: (token, id, body) => request(`/admin/users/${encodeURIComponent(id)}`, { token, method: 'PATCH', body }),
};

const configuredBase = import.meta.env.VITE_API_BASE_URL || '/api/v1';
export const API_BASE_URL = configuredBase.replace(/\/+$/, '');

async function request(path, { token, method = 'GET', body, signal } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  let payload = body;
  if (body !== undefined && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { method, headers, body: payload, signal });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error(`Could not reach the PrepNest API at ${API_BASE_URL}. Check that the backend is running and VITE_API_BASE_URL is correct.`);
  }

  if (response.status === 204) return null;
  const contentType = response.headers.get('content-type') || '';
  const result = contentType.includes('application/json') ? await response.json() : { error: { message: await response.text() } };
  if (!response.ok) throw new Error(result?.error?.message || `Request failed (${response.status}).`);
  return result?.data ?? result;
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

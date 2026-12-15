import { api } from './api.js';

export const emergencyPlanApi = {
  get: (token, signal) => api.request('/emergency-plan', { token, signal }),
  save: (token, body) => api.request('/emergency-plan', { token, method: 'PUT', body }),
};

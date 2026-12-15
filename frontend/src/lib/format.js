export const pick = (value, camel, snake = camel) => value?.[camel] ?? value?.[snake];

export function statusText(status) {
  const labels = { pending: 'Pending', verified: 'Verified', rejected: 'Rejected', info: 'Info', warning: 'Warning', critical: 'Critical' };
  return labels[String(status || '').toLowerCase()] || status || 'Unknown';
}

export function formatDate(value) {
  if (!value) return 'Date unavailable';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date unavailable';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export function formatQuantity(value, unit = '') {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 'Not available';
  const amount = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(Number(value));
  return unit ? `${amount} ${unit}` : amount;
}

export function getErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
  if (error?.name === 'AbortError') return '';
  return error?.message || fallback;
}

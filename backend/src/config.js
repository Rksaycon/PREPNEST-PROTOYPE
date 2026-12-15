import path from 'node:path';

const parseBoolean = (value, fallback = false) => {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
};

const port = Number.parseInt(process.env.PORT ?? '4000', 10);
const warningDays = Number.parseFloat(process.env.LOW_STOCK_WARNING_DAYS ?? '3');
const origins = (process.env.CORS_ORIGINS ?? 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

export const config = Object.freeze({
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number.isInteger(port) && port > 0 ? port : 4000,
  databaseUrl: process.env.DATABASE_URL ?? '',
  dbSsl: parseBoolean(process.env.DB_SSL),
  jwtSecret: process.env.JWT_SECRET ?? '',
  jwtIssuer: process.env.JWT_ISSUER ?? 'prepnest-api',
  jwtAudience: process.env.JWT_AUDIENCE ?? 'prepnest-client',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '30m',
  corsOrigins: origins,
  uploadDir: path.resolve(process.cwd(), process.env.UPLOAD_DIR ?? './private_uploads'),
  trustProxy: Number.parseInt(process.env.TRUST_PROXY ?? '0', 10) || 0,
  lowStockWarningDays: Number.isFinite(warningDays) && warningDays >= 0 ? warningDays : 3,
});

export function assertConfig() {
  const missing = [];
  if (!config.databaseUrl) missing.push('DATABASE_URL');
  if (config.jwtSecret.length < 32 || config.jwtSecret.includes('replace-with')) {
    missing.push('JWT_SECRET (set a random secret with at least 32 characters)');
  }
  if (config.nodeEnv === 'production' && !process.env.CORS_ORIGINS) {
    missing.push('CORS_ORIGINS');
  }
  if (missing.length) {
    throw new Error(`Missing or invalid environment configuration: ${missing.join(', ')}`);
  }
}

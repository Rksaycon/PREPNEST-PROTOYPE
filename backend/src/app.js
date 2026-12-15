import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';
import { pool } from './db.js';
import { AppError, asyncHandler, errorHandler, notFoundHandler } from './errors.js';
import areasRoutes from './routes/areas.js';
import authRoutes from './routes/auth.js';
import householdRoutes from './routes/household.js';
import hazardsRoutes from './routes/hazards.js';
import alertsRoutes from './routes/alerts.js';
import directoryRoutes from './routes/directory.js';
import adminRoutes from './routes/admin.js';

const app = express();
app.disable('x-powered-by');
if (config.trustProxy > 0) app.set('trust proxy', config.trustProxy);

app.use((req, res, next) => {
  req.id = crypto.randomUUID();
  res.setHeader('X-Request-Id', req.id);
  next();
});

app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    if (!origin || config.corsOrigins.includes(origin)) return callback(null, true);
    return callback(new AppError(403, 'This origin is not allowed to access the API.'));
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Authorization', 'Content-Type', 'X-Request-Id'],
  maxAge: 600,
}));
app.use(express.json({ limit: '1mb', strict: true }));
app.use(express.urlencoded({ extended: false, limit: '16kb' }));

app.use('/api/v1', rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: { message: 'Too many requests. Please try again shortly.' } },
}));

app.get('/api/v1/health', asyncHandler(async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ data: { status: 'ok', database: 'available' } });
}));

app.use('/api/v1/areas', areasRoutes);
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/household', householdRoutes);
app.use('/api/v1/hazards', hazardsRoutes);
app.use('/api/v1/alerts', alertsRoutes);
app.use('/api/v1/directory', directoryRoutes);
app.use('/api/v1/admin', adminRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;

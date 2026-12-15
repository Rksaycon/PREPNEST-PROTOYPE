import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { pool } from '../db.js';
import { AppError, asyncHandler } from '../errors.js';

export function signAccessToken(user) {
  return jwt.sign(
    { role: user.role },
    config.jwtSecret,
    {
      subject: user.id,
      expiresIn: config.jwtExpiresIn,
      issuer: config.jwtIssuer,
      audience: config.jwtAudience,
      algorithm: 'HS256',
    },
  );
}

export const requireAuth = asyncHandler(async (req, _res, next) => {
  const header = req.get('authorization') ?? '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) throw new AppError(401, 'Sign in to continue.');

  let claims;
  try {
    claims = jwt.verify(token, config.jwtSecret, {
      issuer: config.jwtIssuer,
      audience: config.jwtAudience,
      algorithms: ['HS256'],
    });
  } catch {
    throw new AppError(401, 'Your session is invalid or has expired. Sign in again.');
  }
  if (typeof claims.sub !== 'string' || !/^[0-9a-f-]{36}$/i.test(claims.sub)) {
    throw new AppError(401, 'Your session is invalid or has expired. Sign in again.');
  }

  const { rows } = await pool.query(
    `SELECT id, name, email, role, is_active
       FROM users
      WHERE id = $1`,
    [claims.sub],
  );
  const user = rows[0];
  if (!user || !user.is_active) throw new AppError(401, 'This account is unavailable.');

  req.user = { id: user.id, name: user.name, email: user.email, role: user.role };
  next();
});

export function requireAdmin(req, _res, next) {
  if (!req.user) return next(new AppError(401, 'Sign in to continue.'));
  if (req.user.role !== 'admin') return next(new AppError(403, 'Administrator access is required.'));
  next();
}

export function requireResident(req, _res, next) {
  if (!req.user) return next(new AppError(401, 'Sign in to continue.'));
  if (req.user.role !== 'resident') return next(new AppError(403, 'This action is for resident accounts.'));
  next();
}

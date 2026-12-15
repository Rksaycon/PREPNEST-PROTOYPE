import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { body } from 'express-validator';
import { pool, withTransaction } from '../db.js';
import { AppError, asyncHandler } from '../errors.js';
import { requireAuth, signAccessToken } from '../middleware/auth.js';
import { validate } from '../validation.js';

const router = Router();
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: { message: 'Too many sign-in attempts. Try again later.' } },
});

router.post('/register', authLimiter,
  body('name').trim().isLength({ min: 1, max: 120 }),
  body('email').trim().isEmail().normalizeEmail(),
  body('password').isString().isLength({ min: 8, max: 72 }),
  body('areaId').isUUID(),
  validate,
  asyncHandler(async (req, res) => {
    if (Buffer.byteLength(req.body.password, 'utf8') > 72) {
      throw new AppError(400, 'Password must be 72 UTF-8 bytes or fewer.');
    }
    const areaResult = await pool.query('SELECT id FROM areas WHERE id = $1', [req.body.areaId]);
    if (!areaResult.rowCount) throw new AppError(400, 'Choose a valid area.');

    const passwordHash = await bcrypt.hash(req.body.password, 12);
    const user = await withTransaction(async (client) => {
      const created = await client.query(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES ($1, lower($2), $3, 'resident')
         RETURNING id, name, email, role, created_at`,
        [req.body.name, req.body.email, passwordHash],
      );
      const resident = created.rows[0];
      await client.query(
        `INSERT INTO households (user_id, area_id, members, profile_complete)
         VALUES ($1, $2, 1, false)`,
        [resident.id, req.body.areaId],
      );
      return resident;
    });

    res.status(201).json({
      data: {
        user,
        accessToken: signAccessToken(user),
        tokenType: 'Bearer',
        profileComplete: false,
      },
    });
  }),
);

router.post('/login', authLimiter,
  body('email').trim().isEmail().normalizeEmail(),
  body('password').isString().isLength({ min: 1, max: 72 }),
  validate,
  asyncHandler(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT id, name, email, password_hash, role, is_active
         FROM users
        WHERE lower(email) = lower($1)`,
      [req.body.email],
    );
    const user = rows[0];
    if (!user || !user.is_active || !(await bcrypt.compare(req.body.password, user.password_hash))) {
      throw new AppError(401, 'Email or password is incorrect.');
    }
    const household = await pool.query('SELECT profile_complete FROM households WHERE user_id = $1', [user.id]);
    const publicUser = { id: user.id, name: user.name, email: user.email, role: user.role };
    res.json({
      data: {
        user: publicUser,
        accessToken: signAccessToken(publicUser),
        tokenType: 'Bearer',
        profileComplete: Boolean(household.rows[0]?.profile_complete),
      },
    });
  }),
);

router.get('/me', requireAuth, asyncHandler(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT h.id AS household_id, h.area_id, h.profile_complete
       FROM households h WHERE h.user_id = $1`,
    [req.user.id],
  );
  res.json({ data: { user: req.user, household: rows[0] ?? null } });
}));

export default router;

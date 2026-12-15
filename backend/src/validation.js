import { validationResult } from 'express-validator';
import { AppError } from './errors.js';

export function validate(req, _res, next) {
  const result = validationResult(req);
  if (!result.isEmpty()) {
    return next(new AppError(400, 'Please correct the highlighted fields.', result.array().map((item) => ({
      field: item.path,
      message: item.msg,
    }))));
  }
  next();
}

export function parsePagination(req, _res, next) {
  const limit = Number.parseInt(req.query.limit ?? '25', 10);
  const offset = Number.parseInt(req.query.offset ?? '0', 10);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0) {
    return next(new AppError(400, 'Pagination must use limit 1-100 and a nonnegative offset.'));
  }
  req.pagination = { limit, offset };
  next();
}

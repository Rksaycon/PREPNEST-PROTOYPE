export class AppError extends Error {
  constructor(status, message, details = undefined) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.details = details;
  }
}

export const asyncHandler = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

export function notFoundHandler(req, res, next) {
  next(new AppError(404, 'The requested API route was not found.'));
}

export function errorHandler(error, req, res, _next) {
  if (res.headersSent) return;

  let status = Number.isInteger(error.status) ? error.status : 500;
  let message = status >= 500 ? 'The server could not complete the request.' : error.message;
  let details = error.details;

  if (error.type === 'entity.too.large') {
    status = 413;
    message = 'The request body is too large.';
  } else if (error.code === 'LIMIT_FILE_SIZE') {
    status = 413;
    message = 'The uploaded image must be 5 MB or smaller.';
  } else if (error.code === 'LIMIT_UNEXPECTED_FILE') {
    status = 400;
    message = 'Only one image may be uploaded in the image field.';
  } else if (error.code === '23505') {
    status = 409;
    message = 'A record with that value already exists.';
  } else if (error.code === '23503') {
    status = 400;
    message = 'A referenced record does not exist or cannot be removed.';
  } else if (error.code === '23514' || error.code === '22P02') {
    status = 400;
    message = 'One or more values are outside the allowed range.';
  }

  const requestId = req.id ?? 'unknown';
  const log = {
    level: status >= 500 ? 'error' : 'warn',
    event: 'http.request_failed',
    requestId,
    method: req.method,
    path: req.originalUrl?.split('?')[0],
    status,
    error: error.message,
  };
  if (status >= 500) log.stack = error.stack;
  console.error(JSON.stringify(log));

  const payload = { error: { message, requestId } };
  if (details) payload.error.details = details;
  res.status(status).json(payload);
}

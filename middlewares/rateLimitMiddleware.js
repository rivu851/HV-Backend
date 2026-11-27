import { rateLimit } from 'express-rate-limit';
import ApiError from '../utils/ApiError.js';

export default function createRateLimiter(config) {
  return createLimiter(
    config.RATE_LIMIT_WINDOW_MS,
    config.RATE_LIMIT_MAX_REQUESTS,
    {
      skip: (req) =>
        /^\/ready\/?$/i.test(req.path) && ['GET', 'HEAD'].includes(req.method),
    },
  );
}

export function createLimiter(windowMs, limit, options = {}) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    ...options,
    handler(req, res, next) {
      next(new ApiError(429, 'RATE_LIMIT_EXCEEDED', 'Too many requests'));
    },
  });
}

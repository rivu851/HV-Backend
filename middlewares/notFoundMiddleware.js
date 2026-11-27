import ApiError from '../utils/ApiError.js';

export default function notFoundMiddleware(req, res, next) {
  next(new ApiError(404, 'NOT_FOUND', 'Resource not found'));
}

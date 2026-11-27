import ApiError from '../utils/ApiError.js';

export default function requireAdmin(req, res, next) {
  if (!['ADMIN', 'SUPER_ADMIN'].includes(req.user?.role)) {
    throw new ApiError(
      403,
      'FORBIDDEN',
      'Administrator permissions are required',
    );
  }
  next();
}

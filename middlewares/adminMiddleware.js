import ApiError from '../utils/ApiError.js';

export const isAdminRole = (role) => ['ADMIN', 'SUPER_ADMIN'].includes(role);

export default function requireAdmin(req, res, next) {
  if (!isAdminRole(req.user?.role)) {
    throw new ApiError(
      403,
      'FORBIDDEN',
      'Administrator permissions are required',
    );
  }
  next();
}

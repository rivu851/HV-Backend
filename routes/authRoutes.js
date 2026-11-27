import { Router } from 'express';
import {
  changePassword,
  login,
  logoutAll,
  me,
  register,
} from '../controllers/authController.js';
import requireAdmin from '../middlewares/adminMiddleware.js';
import authenticate from '../middlewares/authMiddleware.js';
import { createLimiter } from '../middlewares/rateLimitMiddleware.js';
import validate from '../middlewares/validateMiddleware.js';
import {
  changePasswordBody,
  loginBody,
  registerBody,
} from '../validations/authValidation.js';

export default function createAuthRoutes(config) {
  const router = Router();
  const limit = createLimiter(
    config.AUTH_RATE_LIMIT_WINDOW_MS,
    config.AUTH_RATE_LIMIT_MAX_REQUESTS,
  );
  router.post('/login', limit, validate({ body: loginBody }), (req, res) =>
    login(req, res, config),
  );
  router.post(
    '/register',
    createLimiter(
      config.AUTH_RATE_LIMIT_WINDOW_MS,
      config.AUTH_RATE_LIMIT_MAX_REQUESTS,
    ),
    validate({ body: registerBody }),
    (req, res) => register(req, res, config),
  );
  const requireAccount = (req, res, next) =>
    req.user.role === 'CUSTOMER' ? next() : requireAdmin(req, res, next);
  router.use(authenticate(config), requireAccount);
  router.get('/me', me);
  router.patch(
    '/change-password',
    limit,
    validate({ body: changePasswordBody }),
    (req, res) => changePassword(req, res, config),
  );
  router.post('/logout-all', logoutAll);
  return router;
}

import User from '../models/User.js';
import ApiError from '../utils/ApiError.js';
import { verifyJWT } from '../utils/generateJWT.js';

export const invalidSession = () =>
  new ApiError(
    401,
    'UNAUTHORIZED',
    'A valid administrator session is required',
  );

export default function authenticate(config) {
  return async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    const match = /^Bearer ([A-Za-z0-9_.-]+)$/i.exec(
      req.get('Authorization') ?? '',
    );
    if (!match || match[1].length > 4096 || !config.JWT_SECRET)
      throw invalidSession();
    let claims;
    try {
      claims = verifyJWT(match[1], config);
    } catch {
      throw invalidSession();
    }
    if (
      typeof claims !== 'object' ||
      !claims ||
      !Number.isSafeInteger(claims.exp) ||
      !Number.isSafeInteger(claims.version) ||
      !/^[a-f0-9]{24}$/.test(claims.sub ?? '')
    ) {
      throw invalidSession();
    }
    const user = await User.findOne({
      _id: claims.sub,
      status: 'ACTIVE',
      tokenVersion: claims.version,
    }).lean();
    if (!user) throw invalidSession();
    req.user = user;
    next();
  };
}

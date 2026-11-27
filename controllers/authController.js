import User from '../models/User.js';
import ApiError from '../utils/ApiError.js';
import ApiResponse from '../utils/ApiResponse.js';
import { invalidSession } from '../middlewares/authMiddleware.js';
import { isAdminRole } from '../middlewares/adminMiddleware.js';
import { ensureIndexes } from '../utils/ensureIndexes.js';
import { generateJWT } from '../utils/generateJWT.js';
import { comparePassword, hashPassword } from '../utils/passwordUtils.js';

const dummyHashes = new Map();
const account = ({ _id, name, email, role, status, lastLoginAt }) => ({
  id: _id,
  name,
  email,
  role,
  status,
  lastLoginAt,
});

function requireAuthConfig(config) {
  if (!config.JWT_SECRET)
    throw new ApiError(
      503,
      'AUTH_UNAVAILABLE',
      'Account authentication is not configured',
    );
}

function sessionData(user, config) {
  return {
    accessToken: generateJWT(user, config),
    expiresIn: config.JWT_EXPIRES_IN,
    user: account(user),
  };
}

export async function register(req, res, config) {
  res.set('Cache-Control', 'private, no-store');
  requireAuthConfig(config);
  const { name, email, password } = req.validated.body;
  await ensureIndexes(User);
  const user = await User.create({
    name,
    email,
    password: await hashPassword(password, config.BCRYPT_SALT_ROUNDS),
    role: 'CUSTOMER',
    lastLoginAt: new Date(),
  });
  res
    .status(201)
    .json(new ApiResponse('Account created', sessionData(user, config)));
}

export async function login(req, res, config) {
  res.set('Cache-Control', 'private, no-store');
  requireAuthConfig(config);
  const { email, password, accountType } = req.validated.body;
  const user = await User.findOne({ email }).select('+password');
  if (!dummyHashes.has(config.BCRYPT_SALT_ROUNDS)) {
    dummyHashes.set(
      config.BCRYPT_SALT_ROUNDS,
      hashPassword(
        'Unusable timing comparison input',
        config.BCRYPT_SALT_ROUNDS,
      ),
    );
  }
  const valid = await comparePassword(
    password,
    user?.password ?? (await dummyHashes.get(config.BCRYPT_SALT_ROUNDS)),
  );
  if (!valid || user?.status !== 'ACTIVE')
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  const actualType = isAdminRole(user.role) ? 'ADMIN' : user.role;
  if (accountType && actualType !== accountType)
    throw new ApiError(
      403,
      'ACCOUNT_TYPE_MISMATCH',
      'Select the account type that matches your account',
    );
  const updated = await User.findOneAndUpdate(
    {
      _id: user._id,
      role: user.role,
      status: 'ACTIVE',
      tokenVersion: user.tokenVersion,
    },
    { $set: { lastLoginAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!updated) throw invalidSession();
  res.json(new ApiResponse('Logged in', sessionData(updated, config)));
}

export function me(req, res) {
  res.json(new ApiResponse('Account retrieved', account(req.user)));
}

export async function changePassword(req, res, config) {
  const { currentPassword, newPassword } = req.validated.body;
  const filter = {
    _id: req.user._id,
    status: 'ACTIVE',
    tokenVersion: req.user.tokenVersion,
  };
  const user = await User.findOne(filter).select('+password');
  if (!user || !(await comparePassword(currentPassword, user.password))) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid current password');
  }
  const password = await hashPassword(newPassword, config.BCRYPT_SALT_ROUNDS);
  const result = await User.updateOne(filter, {
    $set: { password, passwordChangedAt: new Date() },
    $inc: { tokenVersion: 1 },
  });
  if (!result.matchedCount) throw invalidSession();
  res.json(new ApiResponse('Password changed. Log in again.'));
}

export async function logoutAll(req, res) {
  const result = await User.updateOne(
    {
      _id: req.user._id,
      status: 'ACTIVE',
      tokenVersion: req.user.tokenVersion,
    },
    { $inc: { tokenVersion: 1 } },
  );
  if (!result.matchedCount) throw invalidSession();
  res.json(new ApiResponse('All sessions signed out'));
}

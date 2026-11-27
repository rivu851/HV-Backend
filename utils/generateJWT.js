import jwt from 'jsonwebtoken';

export function generateJWT(user, config) {
  return jwt.sign({ version: user.tokenVersion }, config.JWT_SECRET, {
    algorithm: 'HS256',
    subject: String(user._id),
    issuer: config.JWT_ISSUER,
    audience: config.JWT_AUDIENCE,
    expiresIn: config.JWT_EXPIRES_IN,
  });
}

export function verifyJWT(token, config) {
  return jwt.verify(token, config.JWT_SECRET, {
    algorithms: ['HS256'],
    issuer: config.JWT_ISSUER,
    audience: config.JWT_AUDIENCE,
  });
}

import bcrypt from 'bcryptjs';
export const hashPassword = (password, rounds) => bcrypt.hash(password, rounds);
export const comparePassword = (password, hash) =>
  bcrypt.compare(password, hash);

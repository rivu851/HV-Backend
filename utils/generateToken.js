import { randomBytes } from 'node:crypto';

export const generateToken = () => randomBytes(16).toString('hex');

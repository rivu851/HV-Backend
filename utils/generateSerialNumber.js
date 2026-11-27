import { randomUUID } from 'node:crypto';

export const generateSerialNumber = () => 'HV-' + randomUUID();

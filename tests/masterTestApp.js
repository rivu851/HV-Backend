import { randomUUID } from 'node:crypto';
import request from 'supertest';
import createApp from '../app.js';
import User from '../models/User.js';
import { hashPassword } from '../utils/passwordUtils.js';
import { adminTestConfig } from './adminTestApp.js';

export const apiRoot = '/api/v1';
export const adminRoot = apiRoot + '/admin';
export const authRoot = apiRoot + '/auth';
export const password = 'Isolated test password only!';
export const bearer = (token) => 'Bearer ' + token;

export function masterApp(overrides = {}) {
  const config = adminTestConfig({
    RATE_LIMIT_MAX_REQUESTS: 1000,
    ...overrides,
  });
  return { config, api: request(createApp(config)) };
}

export async function testAdmin(config, role = 'SUPER_ADMIN') {
  return User.create({
    name: 'Isolated admin',
    email: randomUUID() + '@example.com',
    password: await hashPassword(password, config.BCRYPT_SALT_ROUNDS),
    role,
  });
}

export async function loginAs(api, user, candidate = password) {
  const result = await api
    .post(authRoot + '/login')
    .send({ email: user.email, password: candidate })
    .expect(200);
  return result.body.data.accessToken;
}

export async function categoryAs(api, token, details = {}) {
  const result = await api
    .post(adminRoot + '/categories')
    .set('Authorization', bearer(token))
    .send({ name: 'Category ' + randomUUID(), ...details })
    .expect(201);
  return result.body.data;
}

export async function productAs(api, token, categoryId, details = {}) {
  const result = await api
    .post(adminRoot + '/products')
    .set('Authorization', bearer(token))
    .send({
      name: 'Creatine 100g Lemon',
      sku: 'CR-' + randomUUID(),
      categoryId,
      weight: 100,
      weightUnit: 'g',
      flavour: 'Lemon',
      ...details,
    })
    .expect(201);
  return result.body.data;
}

export function collectBuffer(response, done) {
  const chunks = [];
  response.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
  response.once('end', () => done(null, Buffer.concat(chunks)));
  response.once('error', done);
}

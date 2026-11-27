import jwt from 'jsonwebtoken';
import { expect, it } from 'vitest';
import User from '../models/User.js';
import { useReplicaSet } from './adminTestApp.js';
import {
  adminRoot,
  authRoot,
  bearer,
  loginAs,
  masterApp,
  password,
  testAdmin,
} from './masterTestApp.js';

useReplicaSet('hv_auth_tests', false);

it('registers only customers and prevents duplicate accounts', async () => {
  const { api, config } = masterApp();
  const admin = await testAdmin(config);
  const registration = {
    name: 'New Customer',
    email: 'signup@example.com',
    password,
  };
  for (const extra of [{ role: 'ADMIN' }, { accountType: 'ADMIN' }]) {
    await api
      .post(authRoot + '/register')
      .send({ ...registration, ...extra })
      .expect(400);
  }
  await api
    .post(authRoot + '/register')
    .send({ ...registration, email: admin.email })
    .expect(409);
  const signup = await api
    .post(authRoot + '/register')
    .send(registration)
    .expect(201);
  expect(signup.body.data.user).toMatchObject({
    email: registration.email,
    role: 'CUSTOMER',
  });
  expect(signup.body.data.user).not.toHaveProperty('password');
  const authorization = bearer(signup.body.data.accessToken);
  await api
    .get(authRoot + '/me')
    .set('Authorization', authorization)
    .expect(200);
  await api
    .get(adminRoot + '/products')
    .set('Authorization', authorization)
    .expect(403);
  await api
    .post(authRoot + '/register')
    .send({ ...registration, email: registration.email.toUpperCase() })
    .expect(409);
  await api
    .post(authRoot + '/login')
    .send({ email: registration.email, password, accountType: 'CUSTOMER' })
    .expect(200);
});

it('authenticates customers for their profile and keeps admin routes restricted', async () => {
  const { api, config } = masterApp();
  const admin = await testAdmin(config, 'ADMIN');
  const customer = await User.create({
    name: 'Test Customer',
    email: 'customer@example.com',
    password: (await User.findById(admin._id).select('+password')).password,
    role: 'CUSTOMER',
  });

  for (const [user, accountType] of [
    [admin, 'CUSTOMER'],
    [customer, 'ADMIN'],
  ]) {
    const mismatch = await api
      .post(authRoot + '/login')
      .send({ email: user.email, password, accountType })
      .expect(403);
    expect(mismatch.body.code).toBe('ACCOUNT_TYPE_MISMATCH');
    expect(mismatch.body).not.toHaveProperty('data.accessToken');
  }

  await api
    .post(authRoot + '/login')
    .send({ email: admin.email, password, accountType: 'ADMIN' })
    .expect(200);
  const login = await api
    .post(authRoot + '/login')
    .send({ email: customer.email, password, accountType: 'CUSTOMER' })
    .expect(200);
  const authorization = bearer(login.body.data.accessToken);
  const profile = await api
    .get(authRoot + '/me')
    .set('Authorization', authorization)
    .expect(200);
  expect(profile.body.data).toMatchObject({
    email: customer.email,
    role: 'CUSTOMER',
  });
  await api
    .get(adminRoot + '/products')
    .set('Authorization', authorization)
    .expect(403);
  await api
    .post(authRoot + '/logout-all')
    .set('Authorization', authorization)
    .expect(200);
  await api
    .get(authRoot + '/me')
    .set('Authorization', authorization)
    .expect(401);
});

it('logs in, returns a safe account, and protects administrative routes', async () => {
  const { api, config } = masterApp();
  const user = await testAdmin(config, 'ADMIN');
  await api.get(adminRoot + '/products').expect(401);
  await api
    .post(authRoot + '/login')
    .send({ email: user.email, password: 'wrong' })
    .expect(401);
  await api
    .post(authRoot + '/login')
    .send({ email: 'unknown@example.com', password })
    .expect(401);
  const token = await loginAs(api, user);
  const me = await api
    .get(authRoot + '/me')
    .set('Authorization', bearer(token))
    .expect(200);
  expect(me.body.data).toMatchObject({ email: user.email, role: 'ADMIN' });
  expect(me.body.data).not.toHaveProperty('password');
  await api
    .get(adminRoot + '/products')
    .set('Authorization', bearer(token))
    .expect(200);
  await User.collection.updateOne(
    { _id: user._id },
    { $set: { role: 'VIEWER' } },
  );
  await api
    .get(adminRoot + '/products')
    .set('Authorization', bearer(token))
    .expect(403);
  await User.updateOne({ _id: user._id }, { status: 'INACTIVE' });
  await api
    .get(authRoot + '/me')
    .set('Authorization', bearer(token))
    .expect(401);
});

it('rejects malformed, expired, wrong audience, wrong issuer, and wrong algorithm tokens', async () => {
  const { api, config } = masterApp();
  const user = await testAdmin(config);
  const options = {
    subject: String(user._id),
    issuer: config.JWT_ISSUER,
    audience: config.JWT_AUDIENCE,
    expiresIn: 60,
  };
  for (const bad of [
    'broken',
    jwt.sign({ version: 0 }, config.JWT_SECRET, { ...options, expiresIn: -1 }),
    jwt.sign({ version: 0 }, config.JWT_SECRET, {
      ...options,
      audience: 'wrong',
    }),
    jwt.sign({ version: 0 }, config.JWT_SECRET, {
      ...options,
      issuer: 'wrong',
    }),
    jwt.sign({ version: 0 }, config.JWT_SECRET, {
      ...options,
      algorithm: 'HS384',
    }),
  ]) {
    await api
      .get(authRoot + '/me')
      .set('Authorization', bearer(bad))
      .expect(401);
  }
});

it('changes passwords, enforces bcrypt byte limits, and revokes prior JWTs', async () => {
  const { api, config } = masterApp();
  const user = await testAdmin(config);
  const token = await loginAs(api, user);
  const replacement = 'Completely separate test password!';
  await api
    .patch(authRoot + '/change-password')
    .set('Authorization', bearer(token))
    .send({ currentPassword: password, newPassword: '😀'.repeat(19) })
    .expect(400);
  await api
    .patch(authRoot + '/change-password')
    .set('Authorization', bearer(token))
    .send({ currentPassword: 'wrong', newPassword: replacement })
    .expect(401);
  await api
    .patch(authRoot + '/change-password')
    .set('Authorization', bearer(token))
    .send({ currentPassword: password, newPassword: replacement })
    .expect(200);
  await api
    .get(authRoot + '/me')
    .set('Authorization', bearer(token))
    .expect(401);
  await api
    .post(authRoot + '/login')
    .send({ email: user.email, password })
    .expect(401);
  const newToken = await loginAs(api, user, replacement);
  await api
    .post(authRoot + '/logout-all')
    .set('Authorization', bearer(newToken))
    .expect(200);
  await api
    .get(authRoot + '/me')
    .set('Authorization', bearer(newToken))
    .expect(401);
});

it('rate limits repeated unsuccessful logins independently of the global limit', async () => {
  const { api } = masterApp({ AUTH_RATE_LIMIT_MAX_REQUESTS: 2 });
  const body = { email: 'attempt@example.com', password };
  await api
    .post(authRoot + '/login')
    .send(body)
    .expect(401);
  await api
    .post(authRoot + '/login')
    .send(body)
    .expect(401);
  await api
    .post(authRoot + '/login')
    .send(body)
    .expect(429);
});

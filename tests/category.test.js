import { expect, it } from 'vitest';
import { useReplicaSet } from './adminTestApp.js';
import {
  adminRoot,
  bearer,
  categoryAs,
  loginAs,
  masterApp,
  testAdmin,
} from './masterTestApp.js';

useReplicaSet('hv_category_tests', false);

it('normalizes categories, rejects duplicates, supports reads, updates and soft deactivation', async () => {
  const { api, config } = masterApp();
  const token = await loginAs(api, await testAdmin(config));
  const auth = bearer(token);
  const path = adminRoot + '/categories';
  const category = await categoryAs(api, token, { name: ' Whey   Protein ' });
  expect(category).toMatchObject({
    name: 'Whey Protein',
    slug: 'whey-protein',
    status: 'ACTIVE',
  });
  await api
    .post(path)
    .set('Authorization', auth)
    .send({ name: 'whey protein', slug: 'different' })
    .expect(409);
  await api
    .post(path)
    .set('Authorization', auth)
    .send({ name: 'Something else', slug: 'Whey Protein' })
    .expect(409);
  await api
    .get(path + '/' + category._id)
    .set('Authorization', auth)
    .expect(200);
  await api
    .patch(path + '/' + category._id)
    .set('Authorization', auth)
    .send({ name: 'Whey Isolate', description: 'Supplied label information' })
    .expect(200);
  const result = await api
    .get(path)
    .set('Authorization', auth)
    .query({ search: 'isolate', status: 'ACTIVE', limit: 1 })
    .expect(200);
  expect(result.body.data.items[0]).toMatchObject({
    name: 'Whey Isolate',
    slug: 'whey-protein',
  });
  await api
    .patch(path + '/' + category._id + '/deactivate')
    .set('Authorization', auth)
    .expect(200);
  const inactive = await api
    .get(path + '/' + category._id)
    .set('Authorization', auth)
    .expect(200);
  expect(inactive.body.data.status).toBe('INACTIVE');
  await api
    .delete(path + '/' + category._id)
    .set('Authorization', auth)
    .expect(404);
});

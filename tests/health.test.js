import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { z } from 'zod';
import createApp from '../app.js';
import { isDatabaseReady } from '../config/db.js';
import { validateEnv } from '../config/env.js';
import errorMiddleware from '../middlewares/errorMiddleware.js';
import validateMiddleware from '../middlewares/validateMiddleware.js';
import express from 'express';

vi.mock('../config/db.js', () => ({ isDatabaseReady: vi.fn() }));

const testEnv = {
  NODE_ENV: 'test',
  MONGODB_URI: 'mongodb://localhost:27017/supplement_test',
};

describe('Phase 1 API', () => {
  let app;

  beforeEach(() => {
    isDatabaseReady.mockReset();
    app = createApp(validateEnv(testEnv));
  });

  it('returns API metadata', async () => {
    const { body } = await request(app).get('/api/v1').expect(200);
    expect(body).toEqual({
      success: true,
      message: 'API is operational',
      data: { name: 'supplement-backend', version: '1.0.0', status: 'UP' },
    });
  });

  it('reports liveness independently of database readiness', async () => {
    isDatabaseReady.mockReturnValue(false);
    const { body } = await request(app).get('/api/v1/health').expect(200);
    expect(body).toEqual({
      success: true,
      message: 'Server is healthy',
      data: { status: 'UP' },
    });
    expect(isDatabaseReady).not.toHaveBeenCalled();
  });

  it('reports readiness when MongoDB is connected', async () => {
    isDatabaseReady.mockReturnValue(true);
    const { body } = await request(app).get('/api/v1/ready').expect(200);
    expect(body).toMatchObject({ success: true, data: { status: 'UP' } });
  });

  it('returns 503 when MongoDB is disconnected', async () => {
    isDatabaseReady.mockReturnValue(false);
    const { body, headers } = await request(app)
      .get('/api/v1/ready')
      .expect(503);
    expect(body).toEqual({
      success: false,
      message: 'Server is not ready',
      code: 'DATABASE_UNAVAILABLE',
      requestId: headers['x-request-id'],
    });
  });

  it('returns a standard error envelope for undefined routes', async () => {
    const { body, headers } = await request(app)
      .get('/api/v1/missing')
      .expect(404);
    expect(body).toEqual({
      success: false,
      message: 'Resource not found',
      code: 'NOT_FOUND',
      requestId: headers['x-request-id'],
    });
  });

  it('handles malformed JSON before routing', async () => {
    const { body, headers } = await request(app)
      .post('/api/v1/health')
      .type('json')
      .send('{"broken":')
      .expect(400);
    expect(body).toEqual({
      success: false,
      message: 'Request body contains malformed JSON',
      code: 'MALFORMED_JSON',
      requestId: headers['x-request-id'],
    });
  });

  it('generates unique request IDs independently of supplied headers', async () => {
    const first = await request(app)
      .get('/api/v1/health')
      .set('X-Request-ID', 'external-id');
    const second = await request(app).get('/api/v1/health');
    expect(first.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(second.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(second.headers['x-request-id']).not.toBe(
      first.headers['x-request-id'],
    );
  });

  it('returns standardized rate limit errors', async () => {
    const limitedApp = createApp(
      validateEnv({ ...testEnv, RATE_LIMIT_MAX_REQUESTS: '1' }),
    );
    await request(limitedApp).get('/api/v1/health').expect(200);
    const { body, headers } = await request(limitedApp)
      .get('/api/v1/health')
      .expect(429);
    expect(body).toMatchObject({
      success: false,
      code: 'RATE_LIMIT_EXCEEDED',
      requestId: headers['x-request-id'],
    });
    expect(headers['retry-after']).toBeDefined();
    isDatabaseReady.mockReturnValue(true);
    await request(limitedApp).get('/api/v1/ready').expect(200);
    await request(limitedApp).get('/api/v1/ready').expect(200);
  });

  it('applies the origin allowlist', async () => {
    await request(app)
      .get('/api/v1/health')
      .set('Origin', 'http://localhost:5173')
      .expect('Access-Control-Allow-Origin', 'http://localhost:5173');
    const { headers } = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'https://other.example');
    expect(headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('environment validation', () => {
  it.each([
    ['PORT', '65536'],
    ['NODE_ENV', 'staging'],
    ['MONGODB_URI', ''],
    ['MONGODB_URI', undefined],
    ['CORS_ORIGINS', '*'],
    ['VERIFICATION_BASE_URL', 'invalid'],
    ['RATE_LIMIT_WINDOW_MS', '0'],
    ['RATE_LIMIT_MAX_REQUESTS', 'abc'],
  ])('rejects invalid %s', (field, value) => {
    expect(() => validateEnv({ ...testEnv, [field]: value })).toThrow(field);
  });

  it('requires HTTPS verification URLs in production', () => {
    expect(() => validateEnv({ ...testEnv, NODE_ENV: 'production' })).toThrow(
      'VERIFICATION_BASE_URL',
    );
  });

  it('parses multiple origins and accepts HTTPS in production', () => {
    const config = validateEnv({
      ...testEnv,
      NODE_ENV: 'production',
      VERIFICATION_BASE_URL: 'https://verify.brand-name.com',
      JWT_SECRET: 'isolated-test-key-with-more-than-32-characters',
      CORS_ORIGINS: 'https://example.com, https://admin.example.com',
    });
    expect(config.CORS_ORIGINS).toEqual([
      'https://example.com',
      'https://admin.example.com',
    ]);
  });
});

describe('request validation', () => {
  it('exposes parsed body, route parameters, and query through req.validated', async () => {
    const app = express();
    app.use(express.json());
    app.post(
      '/items/:id',
      validateMiddleware({
        params: z.object({ id: z.coerce.number().int() }),
        query: z.object({ page: z.coerce.number().int().positive() }),
        body: z.object({ name: z.string().trim() }),
      }),
      (req, res) => res.json(req.validated),
    );
    app.use(errorMiddleware);
    await request(app)
      .post('/items/42?page=2')
      .send({ name: ' Item ', ignored: true })
      .expect(200, {
        params: { id: 42 },
        query: { page: 2 },
        body: { name: 'Item' },
      });
    const { body } = await request(app)
      .post('/items/42?page=0')
      .send({ name: 'Item' })
      .expect(400);
    expect(body).toMatchObject({
      success: false,
      code: 'VALIDATION_ERROR',
      details: [{ path: ['query', 'page'] }],
    });
  });
});

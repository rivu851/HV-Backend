import { randomUUID } from 'node:crypto';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import errorMiddleware from './middlewares/errorMiddleware.js';
import notFoundMiddleware from './middlewares/notFoundMiddleware.js';
import createRateLimiter from './middlewares/rateLimitMiddleware.js';
import createApiRoutes from './routes/index.js';

export default function createApp(config) {
  const app = express();
  app.disable('x-powered-by');
  if (config.TRUST_PROXY_HOPS) app.set('trust proxy', config.TRUST_PROXY_HOPS);

  app.use((req, res, next) => {
    req.id = randomUUID();
    res.setHeader('X-Request-ID', req.id);
    next();
  });
  app.use(helmet());
  app.use(
    cors({
      origin: config.CORS_ORIGINS,
      exposedHeaders: ['Content-Disposition', 'X-Request-ID'],
    }),
  );
  app.use(
    morgan(':method :status :response-time ms :res[x-request-id]', {
      skip: () => config.NODE_ENV === 'test',
    }),
  );
  app.use(
    '/api/v1',
    createRateLimiter(config),
    express.json({ limit: '1mb' }),
    createApiRoutes(config),
  );
  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}

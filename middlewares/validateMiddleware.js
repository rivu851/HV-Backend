import { z } from 'zod';

export default function validateMiddleware(schemas) {
  const schema = z.object(schemas);

  return async (req, res, next) => {
    req.validated = await schema.parseAsync({
      body: req.body,
      params: req.params,
      query: req.query,
      headers: req.headers,
    });
    next();
  };
}

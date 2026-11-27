import { isIP } from 'node:net';
import dotenv from 'dotenv';
import { z } from 'zod';

const positiveInteger = z.coerce.number().int().positive();
const webUrl = z.url({ protocol: /^https?$/ });
const origin = webUrl.refine((value) => {
  return URL.parse(value)?.origin === value;
}, 'Expected a canonical HTTP or HTTPS origin');

const verificationBase = webUrl.max(512).transform((value, context) => {
  const url = URL.parse(value);
  if (
    !url ||
    url.href.length > 512 ||
    url.username ||
    url.password ||
    /[?#]/.test(url.href)
  ) {
    context.addIssue({
      code: 'custom',
      message:
        'Expected a verification URL of at most 512 characters without credentials, query, or fragment',
    });
    return z.NEVER;
  }
  return url.href.replace(/\/+$/, '');
});

function isProductionVerificationUrl(value) {
  const url = URL.parse(value);
  if (url?.protocol !== 'https:') return false;
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  return (
    hostname.includes('.') &&
    !isIP(hostname) &&
    !/(^|\.)(localhost|local|test|invalid|example|internal|onion|localdomain|home\.arpa|example\.(com|net|org))$/.test(
      hostname,
    )
  );
}

const schema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: positiveInteger.max(65535).default(5000),
    MONGODB_URI: z
      .string()
      .trim()
      .regex(/^mongodb(?:\+srv)?:\/\/\S+$/),
    CORS_ORIGINS: z
      .string()
      .default('http://localhost:5173')
      .transform((value) =>
        value.trim() ? value.split(',').map((entry) => entry.trim()) : [],
      )
      .pipe(z.array(origin)),
    VERIFICATION_BASE_URL: verificationBase.prefault('http://localhost:5173'),
    RATE_LIMIT_WINDOW_MS: positiveInteger.max(2147483647).default(900000),
    RATE_LIMIT_MAX_REQUESTS: positiveInteger.default(100),
    MAX_QR_GENERATION_QUANTITY: positiveInteger.max(10000).default(1000),
    JWT_SECRET: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.string().min(32).max(512).optional(),
    ),
    JWT_EXPIRES_IN: z
      .string()
      .regex(/^\d{1,7}[smhd]$/)
      .transform((value) => {
        const units = { s: 1, m: 60, h: 3600, d: 86400 };
        return Number(value.slice(0, -1)) * units[value.at(-1)];
      })
      .pipe(z.int().min(1).max(30 * 86400))
      .prefault('30d'),
    JWT_ISSUER: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .default('hv-nutrition-backend'),
    JWT_AUDIENCE: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .default('hv-nutrition-admin'),
    BCRYPT_SALT_ROUNDS: positiveInteger.min(10).max(14).default(12),
    AUTH_RATE_LIMIT_WINDOW_MS: positiveInteger.max(2147483647).default(900000),
    AUTH_RATE_LIMIT_MAX_REQUESTS: positiveInteger.max(1000).default(10),
    QR_IMAGE_WIDTH: positiveInteger.min(200).max(1200).default(600),
    MAX_PDF_LABEL_COPIES: positiveInteger.max(500).default(500),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(1).max(5).optional(),
  })
  .superRefine((value, context) => {
    if (value.NODE_ENV === 'production' && !value.JWT_SECRET) {
      context.addIssue({
        code: 'custom',
        path: ['JWT_SECRET'],
        message: 'JWT signing secret is required in production',
      });
    }
    if (
      value.NODE_ENV === 'production' &&
      !isProductionVerificationUrl(value.VERIFICATION_BASE_URL)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['VERIFICATION_BASE_URL'],
        message: 'A public HTTPS verification domain is required',
      });
    }
  });

export function validateEnv(source) {
  const result = schema.safeParse(source);
  if (!result.success) {
    const fields = new Set(result.error.issues.map((issue) => issue.path[0]));
    throw new Error(
      `Invalid environment configuration: ${[...fields].join(', ')}`,
    );
  }
  return result.data;
}

export function loadEnv() {
  const { error } = dotenv.config({ quiet: true });
  if (error && error.code !== 'ENOENT') {
    throw new Error('Unable to read the environment file');
  }
  return validateEnv(process.env);
}

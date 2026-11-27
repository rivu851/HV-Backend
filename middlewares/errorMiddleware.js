import mongoose from 'mongoose';
import { ZodError } from 'zod';
import ApiError from '../utils/ApiError.js';

const clientErrors = {
  400: ['BAD_REQUEST', 'Invalid request data'],
  401: ['UNAUTHORIZED', 'Authentication required'],
  403: ['FORBIDDEN', 'Access denied'],
  404: ['NOT_FOUND', 'Resource not found'],
  413: ['PAYLOAD_TOO_LARGE', 'Request body is too large'],
  415: ['UNSUPPORTED_MEDIA_TYPE', 'Unsupported request media type'],
  429: ['RATE_LIMIT_EXCEEDED', 'Too many requests'],
};

function normalizeError(error) {
  if (error instanceof ApiError) return error;
  if (error instanceof ZodError) {
    const details = error.issues.map(({ code, path }) => ({
      code,
      path: path.map(String),
    }));
    return new ApiError(
      400,
      'VALIDATION_ERROR',
      'Invalid request data',
      details,
    );
  }
  if (error instanceof mongoose.Error.ValidationError) {
    return new ApiError(400, 'VALIDATION_ERROR', 'Invalid request data');
  }
  if (error instanceof mongoose.Error.CastError) {
    const code =
      error.kind === 'ObjectId' ? 'INVALID_OBJECT_ID' : 'INVALID_VALUE';
    return new ApiError(400, code, 'Invalid request data');
  }
  if (error?.code === 11000) {
    return new ApiError(409, 'DUPLICATE_KEY', 'Resource already exists');
  }
  if (error?.code === 20 && /transaction numbers/i.test(error.message)) {
    return new ApiError(
      503,
      'TRANSACTIONS_REQUIRED',
      'This operation requires a transaction-capable MongoDB deployment',
    );
  }
  if (error?.type === 'entity.parse.failed') {
    return new ApiError(
      400,
      'MALFORMED_JSON',
      'Request body contains malformed JSON',
    );
  }
  const status = error?.status ?? error?.statusCode;
  if (Number.isInteger(status) && Object.hasOwn(clientErrors, status)) {
    return new ApiError(status, ...clientErrors[status]);
  }
  return new ApiError(
    500,
    'INTERNAL_SERVER_ERROR',
    'An internal server error occurred',
  );
}

export default function errorMiddleware(error, req, res, next) {
  if (res.headersSent) {
    return next(new Error(`Response failed [${req.id}]`));
  }

  const { status, code, message, details } = normalizeError(error);
  if (status === 500) {
    console.error(`Internal server error [${req.id}]`);
  }

  return res.status(status).json({
    success: false,
    message,
    code,
    requestId: req.id,
    ...(details === undefined ? {} : { details }),
  });
}

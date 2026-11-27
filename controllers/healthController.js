import { isDatabaseReady } from '../config/db.js';
import ApiError from '../utils/ApiError.js';
import ApiResponse from '../utils/ApiResponse.js';
import metadata from '../package.json' with { type: 'json' };

export function getApiInfo(req, res) {
  res.json(
    new ApiResponse('API is operational', {
      name: metadata.name,
      version: metadata.version,
      status: 'UP',
    }),
  );
}

export function getHealth(req, res) {
  res.json(new ApiResponse('Server is healthy', { status: 'UP' }));
}

export function getReadiness(req, res) {
  if (!isDatabaseReady()) {
    throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'Server is not ready');
  }
  res.json(new ApiResponse('Server is ready', { status: 'UP' }));
}

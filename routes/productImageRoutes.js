import express from 'express';
import ApiError from '../utils/ApiError.js';

const router = express.Router();
const imageTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];

function cloudinaryConfig() {
  const {
    CLOUDINARY_CLOUD_NAME: cloud,
    CLOUDINARY_API_KEY: key,
    CLOUDINARY_API_SECRET: secret,
    CLOUDINARY_URL: url,
  } = process.env;
  if (cloud && key && secret) return { cloud, key, secret };
  try {
    const config = new URL(url);
    if (
      config.protocol === 'cloudinary:' &&
      config.hostname &&
      config.username &&
      config.password
    ) {
      return {
        cloud: config.hostname,
        key: decodeURIComponent(config.username),
        secret: decodeURIComponent(config.password),
      };
    }
  } catch {
    return null;
  }
  return null;
}

router.get('/', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ configured: Boolean(cloudinaryConfig()) });
});

router.post(
  '/',
  express.raw({ type: imageTypes, limit: 4 * 1024 * 1024, inflate: false }),
  async (req, res) => {
    const config = cloudinaryConfig();
    if (!config) {
      throw new ApiError(
        503,
        'IMAGE_UPLOAD_UNCONFIGURED',
        'Set CLOUDINARY_URL in the backend environment and restart the backend.',
      );
    }
    if (!Buffer.isBuffer(req.body) || !req.body.length) {
      throw new ApiError(
        400,
        'INVALID_IMAGE',
        'Choose a JPEG, PNG, WebP, or AVIF image.',
      );
    }

    const { cloud, key, secret } = config;
    const upload = new FormData();
    upload.set(
      'file',
      new Blob([req.body], { type: req.get('content-type') }),
      'product-image',
    );
    upload.set('folder', 'hv-nutrition/products');
    upload.set('allowed_formats', 'jpg,jpeg,png,webp,avif');

    let response;
    let result;
    try {
      response = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/image/upload`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}`,
          },
          body: upload,
          signal: AbortSignal.timeout(25000),
        },
      );
      result = await response.json();
    } catch {
      throw new ApiError(
        502,
        'IMAGE_UPLOAD_FAILED',
        'Cloudinary could not be reached. Try again.',
      );
    }
    if (response.status === 403) {
      throw new ApiError(
        502,
        'CLOUDINARY_UPLOAD_FORBIDDEN',
        'Cloudinary denied image creation. Use an API key with permission to upload assets in this Cloudinary environment.',
      );
    }
    if (!response.ok || !result?.secure_url?.startsWith('https://')) {
      throw new ApiError(
        502,
        'IMAGE_UPLOAD_REJECTED',
        'Cloudinary rejected the upload. Check the image and backend credentials.',
      );
    }
    res.set('Cache-Control', 'no-store');
    res.json({ url: result.secure_url });
  },
);

export default router;

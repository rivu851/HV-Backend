# HV Nutrition Backend

Node.js 24 and Express 5 REST API for the HV Nutrition supplement catalog. Each sellable variant has one permanent QR identity. The same label can be printed repeatedly and scanned by multiple customers. Product edits, downloads, scans, and reactivation preserve its token and URL. Batch and per-container issuance remain available as a separately protected legacy workflow.

## Local setup

1. Install Node.js 24, then run `npm ci`.
2. Copy `.env.example` to `.env`. Keep the file private and out of Git.
3. Use a MongoDB Atlas URI with an explicit application database name, or use a local replica set. Atlas requires a database user and an IP access list entry for the backend. If the local resolver returns `querySrv ECONNREFUSED`, use the standard `mongodb://` URI from Atlas or repair DNS. [Atlas connection troubleshooting](https://www.mongodb.com/docs/atlas/troubleshoot-connection/)
4. Generate a different cryptographically random JWT secret for each environment, using at least 32 random bytes. Store the secret in your host secret manager or local `.env`.
5. Supply `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` to the seed command through the process environment. Use a masked prompt or secret manager and remove the password from the environment after seeding. The seed creates a `SUPER_ADMIN` account and leaves an existing account with that email intact.
6. Run `npm run seed:admin`, then `npm run dev` for local development or `npm start` for a normal start.

To provision a customer, supply `CUSTOMER_NAME`, `CUSTOMER_EMAIL`, and `CUSTOMER_PASSWORD` through the process environment and run `npm run seed:customer`. Use a masked prompt or secret manager and remove the password from the environment after seeding. An existing account with that email is left intact.

On PowerShell, the masked input can be used as follows.

```powershell
$env:ADMIN_NAME = Read-Host 'Administrator name'
$env:ADMIN_EMAIL = Read-Host 'Administrator email'
$env:ADMIN_PASSWORD = Read-Host 'Administrator password' -MaskInput
try {
  npm run seed:admin
} finally {
  Remove-Item Env:ADMIN_PASSWORD
}
```

| Variable                                                    | Default and purpose                                                                                                          |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                                  | `development`. Supports development, test, and production.                                                                   |
| `PORT`                                                      | `5000`. Use the service-provided port in production.                                                                         |
| `MONGODB_URI`                                               | Required replica-set or Atlas connection URI for transactional workflows.                                                    |
| `CORS_ORIGINS`                                              | `http://localhost:5173`. Comma-separated exact frontend origins. Empty disables cross-origin requests.                       |
| `VERIFICATION_BASE_URL`                                     | `http://localhost:5173`. Set to the final public HTTPS customer frontend base in production.                                 |
| `JWT_SECRET`                                                | Required in production. Without it, development health and public verification can run, and admin login reports unavailable. |
| `JWT_EXPIRES_IN`                                            | `30d`. A duration in whole seconds, minutes, hours, or days up to 30 days.                                                         |
| `JWT_ISSUER`, `JWT_AUDIENCE`                                | `hv-nutrition-backend`, `hv-nutrition-admin`.                                                                                |
| `BCRYPT_SALT_ROUNDS`                                        | `12`. Allowed range 10–14.                                                                                                   |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX_REQUESTS`           | `900000` and `100` requests per client per window.                                                                           |
| `AUTH_RATE_LIMIT_WINDOW_MS`, `AUTH_RATE_LIMIT_MAX_REQUESTS` | `900000` and `10` login or password-change requests per client per window.                                                   |
| `QR_IMAGE_WIDTH`                                            | `600` pixels. Allowed range 200–1200.                                                                                        |
| `MAX_PDF_LABEL_COPIES`                                      | `500` total copies per export.                                                                                               |
| `MAX_QR_GENERATION_QUANTITY`                                | `1000`. Legacy unit issuance limit per request.                                                                              |
| `TRUST_PROXY_HOPS`                                          | Optional. Configure only when the trusted ingress has a known, fixed hop count and prevents shorter paths to the app.        |

## Repository layout

```text
HV-Backend/
  config/        Environment parsing and MongoDB connection lifecycle
  controllers/   Health, auth, catalog, product QR, verification, exports, analytics, legacy issuance
  middlewares/   Authentication, admin authorization, request validation, rate limits, errors
  models/        User, Category, Product, ProductQRCode, ScanHistory, Batch, ProductUnit, GenerationRequest
  routes/        Public endpoints and authenticated admin routers
  scripts/       Administrator seed and explicit product QR migration
  utils/         JWT, password, token, QR, PDF, pagination, and response helpers
  validations/   Zod request schemas
  tests/         HTTP, MongoDB, migration, QR decoding, and regression tests
  app.js         Express application factory
  server.js      Production entry point and graceful shutdown
  vitest.config.js
```

## Schemas and indexes

| Model             | Fields and relationships                                                                                                                       | Indexes beyond `_id`                                                                                  |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| User              | Name, normalized email, bcrypt password hash, role, status, token version, login and password-change timestamps                                | Unique email                                                                                          |
| Category          | Display and normalized names, slug, description, status, timestamps                                                                            | Unique normalized name and slug, status plus ID                                                       |
| Product           | Category reference and legacy category name, SKU, variant identity, editable label text, images, nutrition, optional price, status, timestamps | Unique SKU, category and flavour, category reference plus ID, weight plus ID, flavour, status plus ID |
| ProductQRCode     | One per product, immutable token, URL, serial and generation date, status, scan count and first and last scan times                            | Unique product, token and serial, plus status, creation date and scan count                           |
| ScanHistory       | Product and QR references, scan time, request ID, limited user agent, optional hashed deduplication ID, creation time                          | QR plus event hash plus scan time, product plus scan time plus ID, scan time plus ID                  |
| Batch             | Legacy product reference, batch number, dates, quantity, generated quantity, and status                                                        | Unique product plus batch number, batch number, status plus ID                                        |
| ProductUnit       | Legacy product and batch references, unit number, token, serial, URL, status, scan and activation/revocation fields                            | Unique token, serial and batch/unit pair, plus product, batch/status, status, and creation time       |
| GenerationRequest | Legacy idempotency key, batch, payload hash, quantity, result, creation time                                                                   | Unique idempotency key                                                                                |

A category can have many products. Each product can have one product QR and many recorded scans. Legacy batches and units use independent collections and their original URLs. Existing product identity rules remain in force. Issued variants can update their price, text, nutrition, and images while material identity changes require a new product record.

Indexes are additive. Production database credentials must allow the configured collection and index creation. Back up the database and retain ownership of old verification domains for the lifetime of printed labels.

## API reference

All paths below are relative to `/api/v1`. JSON requests use `Content-Type: application/json`. Send `Authorization: Bearer <access-token>` on administrative requests. JSON successes use `{ success, message, data }`. Error responses provide `code` and `requestId` for diagnosis.

### Public and authentication

| Method and path                      | Behavior                                                                                          |
| ------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `GET /`, `GET /health`, `GET /ready` | API information, liveness, and MongoDB readiness                                                  |
| `POST /auth/login`                   | Accepts `email` and `password`, returns an access token, expiry in seconds, and safe user profile |
| `POST /auth/register`                | Accepts `name`, `email`, and `password`. Creates a customer and returns a session with HTTP 201.  |
| `GET /auth/me`                       | Returns the signed-in account                                                                     |
| `PATCH /auth/change-password`        | Accepts `currentPassword` and `newPassword`, invalidates existing tokens                          |
| `POST /auth/logout-all`              | Increments the account token version and invalidates all prior tokens                             |
| `GET /verify/product/:token`         | Public read-only verification and allow-listed current product details                            |
| `POST /verify/product/:token/scan`   | Records a scan event for an active product and QR                                                 |

JWTs are signed with HS256 and checked for signature, issuer, audience, expiry, account status, role, and token version. Both `ADMIN` and `SUPER_ADMIN` can use the admin routes. Missing or invalid credentials return 401. An authenticated account outside those roles receives 403. There is no public admin registration.

The login body accepts `accountType` as `ADMIN` or `CUSTOMER`. If supplied, it must match the stored account type. Customers can retrieve their profile, change their password, and sign out through the same account endpoints.

### Catalog and QR administration

| Method and path                                                                             | Behavior                                                                                 |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `POST /admin/categories`, `GET /admin/categories`                                           | Create or list categories                                                                |
| `GET /admin/categories/:id`, `PATCH /admin/categories/:id`                                  | Read or edit a category                                                                  |
| `PATCH /admin/categories/:id/deactivate`                                                    | Deactivate a category and retain its references                                          |
| `POST /admin/products`, `GET /admin/products`                                               | Create a variant and its QR in one transaction, or list variants                         |
| `GET /admin/products/:id`, `PATCH /admin/products/:id`                                      | Read or edit a variant                                                                   |
| `PATCH /admin/products/:id/deactivate`, `PATCH /admin/products/:id/reactivate`              | Change product status and retain the existing QR                                         |
| `POST /admin/products/:productId/qr/generate`                                               | Issue a missing QR or return the same existing QR                                        |
| `GET /admin/products/:productId/qr`                                                         | QR metadata and download endpoints                                                       |
| `GET /admin/products/:productId/qr/preview`                                                 | Inline PNG                                                                               |
| `GET /admin/products/:productId/qr/png`, `GET /admin/products/:productId/qr/svg`            | Attachment PNG or SVG                                                                    |
| `GET /admin/products/:productId/qr/pdf`                                                     | Printable A4 labels for one product. Optional query `copies`, `widthMm`, and `heightMm`. |
| `PATCH /admin/products/:productId/qr/disable`, `PATCH /admin/products/:productId/qr/enable` | Change QR status and retain the token and verification URL                               |
| `POST /admin/qr/export/pdf`                                                                 | Printable A4 labels for multiple products                                                |
| `GET /admin/analytics/overview`                                                             | Category, product, QR and scan totals, daily and recent scans, and top scanned products  |
| `GET /admin/analytics/products/:productId`                                                  | Product, current QR counters, and filtered scan activity                                 |
| `GET /admin/analytics/scans`                                                                | Paginated scan history, filterable by date and product                                   |

Categories support `search`, `status`, `page`, and `limit`. Products support literal `search`, `categoryId` or legacy `category`, `sku`, `flavour`, `weight`, `weightUnit`, `status`, `page`, `limit`, and `sort` (`newest`, `oldest`, `name`, `sku`, `weight`, or `price`). List limits are capped at 100. Analytics accepts `from` and `to` as inclusive UTC dates in YYYY-MM-DD format. Those dates filter scan activity. Catalog and QR inventory totals describe their current state. The overview includes up to 366 daily buckets.

Legacy admin paths remain available under `/admin/batches` and `/admin/qr`. Batches support create, list, read, and summary. Legacy QR supports `POST /admin/qr/generate` with `Idempotency-Key`, and GET list, batch, serial, ID, PNG, and SVG routes. Batch transactions and existing unit URLs are unchanged.

### Request and response examples

Create a category with `POST /admin/categories` and `{"name":"Creatine"}`. Use the returned `data._id` in the product creation request.

```json
{
  "name": "Creatine 100g Lemon",
  "sku": "HV-CR-100-LEMON",
  "categoryId": "507f1f77bcf86cd799439011",
  "weight": 100,
  "weightUnit": "g",
  "flavour": "Lemon"
}
```

The create response includes `data.product` and `data.qrCode`. The latter includes the QR ID, serial, token, URL, status, scan information, and protected preview and download endpoint paths. No rendered image appears in this JSON.

A bulk export request can use the default A4 layout or override label dimensions. The default label is 62 × 43 mm. Request widths of 45–190 mm and heights of 35–260 mm.

```json
{
  "products": [{ "productId": "507f1f77bcf86cd799439012", "copies": 24 }],
  "widthMm": 62,
  "heightMm": 43
}
```

### QR permanence and scans

A product-level QR encodes `{VERIFICATION_BASE_URL}/verify/product/{token}`. The unique 32-character lowercase hex token comes from 16 cryptographically random bytes. The QR has an independent UUID-based serial. The database stores the exact URL. A unique product index and transactional issuance prevent duplicate identities. Changing the verification base affects later issuances.

QR rendering uses a black foreground, white background, four-module quiet zone, and medium error correction. PNG and SVG are rendered in memory. PDF export streams vector QR labels directly to the HTTP response. No image or PDF storage service is required. Print at actual size and scan a proof before printing labels in bulk.

A valid and active lookup returns HTTP 200 with `data.verificationStatus: REGISTERED_PRODUCT`, approved product information, and the QR serial/status. Known disabled QR or inactive product states return HTTP 200 with `QR_DISABLED` or `PRODUCT_INACTIVE` and omit product details. An unknown code produces HTTP 404 with `code: INVALID_CODE`. A malformed token produces HTTP 400.

The GET lookup is read-only. The scan POST accepts an optional UUID `eventId`. Reuse that UUID only when retrying the same interaction. A fresh scan returns HTTP 201 and `{"recorded":true}` in `data`. A repeated ID within ten minutes returns HTTP 200 and `{"recorded":false}`. A transaction updates the QR counters and inserts the history record together. A scan for a disabled QR or inactive product returns HTTP 409. Raw IP addresses and precise geolocation are not written to the scan database.

Scans are recorded events. They may include repeats by the same customer. The QR identifies a registered variant. A copied label can point to the same valid product record, so this flow cannot prove physical-container authenticity.

## Frontend integration

1. For the admin dashboard, call `POST /api/v1/auth/login` over HTTPS. Send the access token in the `Authorization` header and store it securely for the configured session lifetime. After expiry, password change, or logout-all, prompt the administrator to log in again.
2. Create the category, then send its ID with the product form. Store the returned QR metadata in the page state. To reopen an existing product, fetch its QR metadata. For an older product without a QR, call its generation endpoint.
3. Use authenticated Fetch or Axios requests for preview, PNG, SVG, and PDF. The preview can use a temporary object URL. For downloads, use the filename from `Content-Disposition` or a known safe fallback. Revoke object URLs after use. Never place JWTs in a URL.
4. For printable quantities, add `?copies=24` or the selected count to the PDF endpoint. Use bulk export when the selection spans products.
5. Send product edits through PATCH and refresh the public data or admin views as needed. Use the analytics endpoints for totals and filtered scan history.

```js
const response = await fetch(apiOrigin + qrCode.previewEndpoint, {
  headers: { Authorization: `Bearer ${accessToken}` },
});
if (!response.ok) throw new Error('QR preview unavailable');
const previewUrl = URL.createObjectURL(await response.blob());
// Assign previewUrl to the image and revoke it when the preview is replaced.
```

For the customer frontend, implement `/verify/product/:token`. Read the token from the route and fetch `GET /api/v1/verify/product/:token` without authorization. Display the status and approved details when available. After a genuine interaction with the registered-product view, post `{eventId: crypto.randomUUID()}` to the scan endpoint and reuse that ID for transport retries. Avoid sending a scan for previews, prefetch, crawler requests, or disabled/inactive results. A customer account is unnecessary.

## Existing catalog migration

Run `npm run migrate:product-qr -- --dry-run` to audit existing products. It reports totals, existing and missing QRs, eligible products, pending category links, and category issues. It disables automatic collection and index creation during the audit. After reviewing the results and backing up the target database, explicitly run `npm run migrate:product-qr -- --apply` with the final verification base set.

Apply mode links legacy category names to normalized categories, adding a category only when needed, and preserves stored legacy names. Products with broken references or invalid category names are reported for manual review. Issuance is idempotent and safe to retry. Existing product QR identities, unit tokens, unit URLs, and batches stay intact. No migration runs during server startup.

## Testing and deployment

Install `mongod` on PATH or set `TEST_MONGOD_BINARY` to its executable path. `npm test` starts an isolated replica set on a loopback port, allocates separate test databases, and removes temporary data at teardown. Tests do not use the application's Atlas URI. Run `npm run test:coverage`, `npm run lint`, and `npm run format:check` before release.

For a standalone local environment, use Atlas or start a separate local replica set on a dedicated port and data directory. For example, start `mongod --replSet hv-dev --bind_ip 127.0.0.1 --port 27018 --dbpath <new-directory>`, connect with `mongosh --port 27018`, and run `rs.initiate({_id: 'hv-dev', members: [{_id: 0, host: 'localhost:27018'}]})`. Use `mongodb://localhost:27018/supplement?replicaSet=hv-dev`. Transactional writes require a replica set or compatible sharded deployment. [MongoDB replica-set setup](https://www.mongodb.com/docs/manual/tutorial/deploy-replica-set/)

On a Node.js host such as Render, select Node 24, use `npm ci` as the build command, `npm start` as the start command, and `/api/v1/ready` as the health check. Set the production environment variables in the host, configure Atlas access for the service, and use HTTPS for the public verification frontend. Verify the configured PORT, readiness, CORS, authenticated downloads, and a QR scan from a phone before release. The HTTP listener starts after MongoDB connects. Shutdown drains HTTP and closes the database connection. The in-memory rate limiter is per instance. A multi-instance deployment requires coordinated rate limits. [Render web services](https://render.com/docs/web-services)

Deploy the customer verification page on the final domain before printing production labels. Maintain Atlas backups and the original domain or redirects for the lifetime of the codes.

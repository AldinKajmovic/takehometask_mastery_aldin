# Document Processing System

A full-stack document-processing application that ingests **PDF, image (PNG/JPG/JPEG), CSV and TXT** files, extracts structured data (supplier, document number, dates, totals, line items, etc.), validates it, and exposes a dashboard for review and confirmation.

- **Backend** — Node.js / Express 5, MongoDB (Mongoose), JWT auth with refresh-token rotation, OCR via Tesseract.js, PDF parsing via pdf-parse.
- **Frontend** — Angular 18 (standalone components, signals), served by nginx in production.
- **Deployment** — Docker Compose for local development.

For the full API contract, request/response shapes, validation rules, status workflow and frontend architecture see [`documentation.md`](./documentation.md).

---

## Repository layout

```
.
├── backend/            Express API, extractors, validators, Mongo models
├── frontend/           Angular 18 SPA + nginx config
├── resources/          Sample documents for testing
├── docker-compose.yml  Local dev stack (mongo + backend + frontend)
└── documentation.md    Full API + frontend reference
```

---

## Running locally with Docker Compose

The compose stack ships everything you need (Mongo, backend, frontend behind nginx).

1. Create `backend/.env`. **All backend config is read from this file** — both `docker compose` and Cloud Run rely on the same set of variables, so the image stays portable.

   ```env
   # Required
   SECRET_KEY=replace-with-a-long-random-string
   MONGODB_URI=mongodb://mongo:27017/docproc        # local docker-compose mongo
   # MONGODB_URI=mongodb+srv://user:pwd@cluster0.xxxxx.mongodb.net/docproc   # Atlas / Cloud Run

   # Common
   PORT=8000                                        # Cloud Run will inject 8080 itself
   APP_ENV=development                              # set to "production" on Cloud Run
   CORS_ORIGINS=http://localhost:3100               # comma-separated; use the frontend Cloud Run URL in prod

   # Optional (defaults shown)
   ALGORITHM=HS256
   ACCESS_TOKEN_EXPIRE_MINUTES=15
   REFRESH_TOKEN_EXPIRE_DAYS=7
   ```

   - **Local with docker-compose** → keep `MONGODB_URI=mongodb://mongo:27017/docproc`. The compose file boots a Mongo container on the same `docproc-net` network.
   - **Cloud Run** → set `MONGODB_URI` to your Atlas (or other managed Mongo) connection string and ignore the `mongo` service in compose. On Cloud Run, store `SECRET_KEY` and `MONGODB_URI` in **Secret Manager** and bind them as env vars; the compose `mongo` service is only there for local dev.

2. Bring up the stack:

   ```bash
   docker compose up --build
   ```

3. Open **http://localhost:3100** — the nginx container proxies `/api/*` to the backend, so the browser only ever talks to one origin.

---

## Running without Docker

### Backend

```bash
cd backend
npm install
# requires a running MongoDB; export MONGODB_URI=mongodb://localhost:27017/docproc
npm run dev          # nodemon on port 8000
npm test             # jest + supertest + mongodb-memory-server
```

System dependency: `tesseract-ocr` must be installed on the host for image OCR (already baked into the Docker image).

### Frontend

```bash
cd frontend
npm install
npm start            # ng serve on http://localhost:3100
```

---

## Environment variables (backend)

| Variable | Required | Default | Notes |
|---|---|---|---|
| `SECRET_KEY` | yes | — | HMAC key for JWT access tokens |
| `MONGODB_URI` | yes | — | Mongo connection string |
| `PORT` | no | `8000` | Cloud Run will inject this |
| `APP_ENV` | no | unset | Set to `production` to enable secure cookies and stricter rate limits |
| `CORS_ORIGINS` | no | `http://localhost:3100` | Comma-separated list |
| `ALGORITHM` | no | `HS256` | JWT alg |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | no | `15` | |
| `REFRESH_TOKEN_EXPIRE_DAYS` | no | `7` | |

---

## Tech stack quick reference

- **Auth** — bcrypt password hashing, HS256 JWT access tokens (httpOnly cookie), opaque refresh tokens stored hashed in Mongo with **family-based rotation + replay detection**, double-submit CSRF token on mutating requests.
- **Extractors** — PDF (`pdf-parse`), images (`tesseract.js` OCR with `sharp` preprocessing), CSV (`csv-parse`), TXT (regex parser).
- **Validation** — required-field checks, total-vs-(subtotal+tax-discount) reconciliation, line-item math, duplicate-document-number detection.
- **Rate limiting** — per-route via `express-rate-limit`.
- **Hardening** — `helmet`, magic-byte file-type verification, file-size + body-size caps, `trust proxy` for correct client IPs behind nginx/Cloud Run.

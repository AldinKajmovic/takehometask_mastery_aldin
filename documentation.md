# Documentation

This document describes the **backend HTTP API** and the **Angular frontend** in detail: every route, every payload, the document lifecycle, validation rules, security model, and the page-level behaviour of the SPA.

- Backend base URL (local Docker): `http://localhost:3100/api` (nginx proxies `/api/*` → backend)
- Backend base URL (direct, dev): `http://localhost:8000/api`
- All JSON. All authenticated routes use **httpOnly cookies** (`access_token`, `refresh_token`) plus a **CSRF double-submit token** on mutating requests.

---

## Table of contents

1. [Authentication & session model](#1-authentication--session-model)
2. [Document lifecycle (workflow)](#2-document-lifecycle-workflow)
3. [Backend API reference](#3-backend-api-reference)
   - [Health](#health)
   - [Auth routes](#auth-routes)
   - [Document routes](#document-routes)
   - [Dashboard route](#dashboard-route)
4. [Data models](#4-data-models)
5. [Validation rules & issue codes](#5-validation-rules--issue-codes)
6. [File-upload pipeline](#6-file-upload-pipeline)
7. [Rate limits](#7-rate-limits)
8. [Error format & HTTP status codes](#8-error-format--http-status-codes)
9. [Frontend documentation](#9-frontend-documentation)

---

## 1. Authentication & session model

### Cookies issued on login / refresh

| Cookie | httpOnly | sameSite | Purpose |
|---|---|---|---|
| `access_token` | yes | `lax` | JWT (HS256), short-lived (15 min default) |
| `refresh_token` | yes | `strict` | Opaque random 64-byte hex token, server stores **sha256** hash |
| `csrf_token` | **no** | `lax` | Random base64url string. The frontend reads it from `document.cookie` and echoes it in the `X-CSRF-Token` header on mutating requests (double-submit pattern) |

In production (`APP_ENV=production`) all cookies are also `Secure`.

### Refresh-token rotation with replay detection

- Each refresh token has a `family` UUID. Successful `POST /api/auth/refresh` rotates the token: marks the old one revoked, issues a new one in the same family.
- If a **revoked** token is presented again, the entire family is revoked — a stolen-and-replayed-token attempt invalidates the legitimate session, forcing re-login.
- `POST /api/auth/logout`, `change-email`, `change-password` revoke the family (or all user families) for safety.

### CSRF

`csrfMiddleware` runs on every mutating request behind a logged-in session. It compares the value of the `csrf_token` cookie with the `X-CSRF-Token` request header. Anonymous requests (no `access_token` cookie / `Authorization: Bearer …`) are not gated, so login/register continue to work.

### Bearer-token fallback

`authMiddleware` accepts `Authorization: Bearer <jwt>` if no cookie is present — useful for non-browser clients / scripts.

---

## 2. Document lifecycle (workflow)

```
                ┌────────────┐
upload  ───►    │ extracted  │ ─── validate ──┐
                └────────────┘                │
                                              ▼
                                  ┌────────────────────┐
                                  │   has errors?      │
                                  └──────┬─────────┬───┘
                                         │ yes     │ no
                                         ▼         ▼
                              ┌─────────────────┐ ┌─────────────┐
                              │  needs_review   │ │  validated  │
                              └────────┬────────┘ └─────────────┘
                                       │
                          PATCH (fix)  │  PATCH(status:rejected)
                                       ▼
                         re-validate every PATCH/confirm
                                       │
                       POST /confirm   │  manual reject
                  (only if no errors)  ▼
                              ┌─────────────────┐
                              │   validated     │
                              └─────────────────┘
                                       │
                                       ▼   PATCH(status:rejected) any time
                              ┌─────────────────┐
                              │    rejected     │   ◄── terminal, never auto-downgraded
                              └─────────────────┘
```

The four `status` values:

| status | meaning |
|---|---|
| `uploaded` | reserved for ingest in flight (never written by the current pipeline; documents land already classified) |
| `needs_review` | extracted but at least one **error**-severity issue is present |
| `validated` | clean — either right away, or after a user fixes errors and confirms |
| `rejected` | user-driven terminal state. **Re-validation will not downgrade a rejected doc back to `needs_review`.** |

Re-validation runs on every `PATCH /api/documents/:id` and `POST /api/documents/:id/confirm`. `confirm` only flips to `validated` if no error-severity issues remain.

---

## 3. Backend API reference

All endpoints are mounted under `/api`.

### Health

#### `GET /api/health`

Liveness probe. No auth.

```json
{ "status": "ok" }
```

---

### Auth routes

All under `/api/auth`. Mutation routes (logout, change-email, change-password) require the CSRF header on top of the access cookie.

#### `POST /api/auth/register`

Public. Creates a new user.

**Body**
```json
{ "email": "user@example.com", "password": "min-8-chars" }
```

**Validation**
- Email: regex `^[^@\s]+@[^@\s]+\.[^@\s]+$`, ≤ 254 chars, normalised to lowercase.
- Password: 8–72 characters.

**Responses**
- `201 Created` → `{ "id": "<ObjectId>", "email": "user@example.com" }`
- `400` invalid input or `Email already registered`
- `429` rate-limited

#### `POST /api/auth/login`

Public. Issues access + refresh cookies.

**Body**
```json
{ "email": "user@example.com", "password": "..." }
```

**Responses**
- `200` → `{ "detail": "Logged in successfully" }` + `Set-Cookie` (access, refresh, csrf)
- `401` → `{ "detail": "Incorrect email or password" }` (timing-equalised — bcrypt is run even on missing user)

#### `POST /api/auth/refresh`

Reads `refresh_token` cookie, rotates it. **Replay-safe** (see §1).

**Responses**
- `200` → new access + refresh + csrf cookies
- `401` if missing / expired / revoked

#### `POST /api/auth/logout`

Revokes the refresh-token family and clears all auth cookies.

- Requires CSRF header (when authed).
- `200` → `{ "detail": "Logged out successfully" }`

#### `GET /api/auth/me`

Returns the current user.

- `200` → `{ "id": "...", "email": "..." }`
- `401` if not authed.

#### `POST /api/auth/change-email`

CSRF-protected. Auth required. Re-prompts the password.

**Body**
```json
{ "new_email": "new@example.com", "current_password": "..." }
```

- `200` → updated `{ id, email }`. **Revokes all of this user's refresh tokens.**
- `401` wrong password / not authed
- `400` invalid email or already in use
- `429` rate-limited (3 / hour)

#### `POST /api/auth/change-password`

CSRF-protected. Auth required.

**Body**
```json
{
  "old_password": "...",
  "new_password": "...",
  "confirm_password": "..."
}
```

- `200` → `{ "detail": "Password updated successfully" }`. Revokes all refresh tokens.
- `400` wrong old password, mismatch, same as old, or fails length rules
- `429` rate-limited (5 / hour)

---

### Document routes

All under `/api/documents`. All require auth. Mutating routes require the CSRF header.

#### `POST /api/documents`  *(upload)*

`multipart/form-data` with field name `file`.

- Allowed extensions: `.pdf`, `.png`, `.jpg`, `.jpeg`, `.csv`, `.txt`.
- Max size: **10 MB** (per file). Body cap: **15 MB**.
- Magic-byte verification on binary types (PDF/PNG/JPG) — a renamed `.exe → .pdf` is rejected with `400`.
- Pipeline: see §6.

**Responses**
- `201 Created` → full `DocumentDetail` (see §4). `status` is either `validated` (clean) or `needs_review` (had errors).
- `400` no file / unsupported type / magic-byte mismatch
- `413` file or body too large
- `429` rate-limited

#### `GET /api/documents`

List the current user's documents, newest first.

**Query params**
| Param | Type | Default | Notes |
|---|---|---|---|
| `page` | int | `1` | |
| `limit` | int | `10` | no hard cap server-side, but UI uses 10 |
| `status` | string | — | optional filter: `uploaded` / `needs_review` / `validated` / `rejected` |

**Response**
```json
{
  "items": [ DocumentDetail, ... ],
  "total": 42,
  "page": 1,
  "limit": 10,
  "pages": 5
}
```

#### `GET /api/documents/:id`

Returns the document (404 if not found **or owned by another user** — same response, no enumeration leak).

#### `PATCH /api/documents/:id`

CSRF-protected. Update editable fields and re-validate.

**Editable fields**

```
documentType  supplier  documentNumber
issueDate     dueDate
currency      subtotal  tax  discount  total
lineItems     status        // status only: needs_review or rejected
```

`issueDate` / `dueDate` are normalised through `normalizeDateInput` (accepts `YYYY-MM-DD`, `MM/DD/YYYY`, `DD/MM/YYYY`, `YYYY/MM/DD`, and a few textual months).

**Behaviour**
- After applying the patch the document is **re-validated**, `issues` is replaced, and `status` becomes `needs_review` if any error remains (unless it is currently `rejected` — that sticks).
- Returns the updated `DocumentDetail`.

#### `POST /api/documents/:id/confirm`

CSRF-protected. Re-validate; if no error-severity issues remain, set status to `validated`.

- `200` → confirmed document (status now `validated`).
- `400` if validation errors are still present, with explanatory message.

#### `DELETE /api/documents/:id`

CSRF-protected. Delete a single document.

- `204 No Content` on success.
- `404` if not found / not owned.

#### `POST /api/documents/bulk-delete`

CSRF-protected. Delete up to **500** docs in one call.

**Body**
```json
{ "ids": ["<ObjectId>", "<ObjectId>", ...] }
```

- IDs that aren't valid ObjectIds are silently dropped (NoSQL-injection guard).
- The query also filters by `userId` so users can only delete their own docs.
- `204` on success.
- `400` if `ids` is empty or > 500.

---

### Dashboard route

#### `GET /api/dashboard`

Returns aggregate stats for the current user.

```json
{
  "total_documents": 42,
  "by_status": {
    "needs_review": 5,
    "validated": 37
  },
  "by_currency_total": {
    "USD": { "total": 12345.67, "count": 30 },
    "EUR": { "total":   456.78, "count":  7 }
  },
  "open_issue_count": 9
}
```

- `by_currency_total` only counts documents with both `currency` and `total` set.
- `open_issue_count` counts **error-severity** issues across all documents.

---

## 4. Data models

### `User`

```ts
{
  _id: ObjectId,
  email: string,           // unique, lowercased
  hashedPassword: string,  // bcrypt, cost 10 — never returned to client
}
```

### `RefreshToken`

```ts
{
  _id: ObjectId,
  userId: ObjectId,
  token:  string,    // sha256(rawToken)
  family: string,    // UUID
  expiresAt: Date,
  revoked: boolean,
}
```

### `DocumentLineItem`

```ts
{
  description?: string,
  quantity?:    number,
  unitPrice?:   number,
  total?:       number,
}
```

### `DocumentIssue`

```ts
{
  code:     string,                       // see §5
  severity: 'error' | 'warning',
  message:  string,
  field?:   string | null,                // dotted path, e.g. "lineItems.0.total"
}
```

### `Document`

```ts
{
  id:             string,         // virtual, mirrors _id
  userId:         ObjectId,
  filename:       string,
  sourceFormat:   string,         // 'pdf' | 'image' | 'csv' | 'txt'
  status:         'uploaded' | 'needs_review' | 'validated' | 'rejected',
  documentType?:  string,         // 'invoice', 'purchase order', ...
  supplier?:      string,
  documentNumber?:string,
  issueDate?:     string,         // ISO date string
  dueDate?:       string,
  currency?:      string,         // ISO 4217-style code, e.g. "USD"
  subtotal?:      number,
  tax?:           number,
  discount?:      number,
  total?:         number,
  lineItems:      DocumentLineItem[],
  issues:         DocumentIssue[],
  rawText?:       string,         // for PDF/TXT/OCR — the full extracted text
}
```

---

## 5. Validation rules & issue codes

The validator runs on upload, on PATCH, and on confirm.

| Code | Severity | Trigger |
|---|---|---|
| `MISSING_FIELD` | error | A field in `[documentType, supplier, documentNumber, issueDate, dueDate, currency, subtotal, tax, total]` is missing |
| `MISSING_LINE_ITEMS` | warning | `lineItems` is empty |
| `INVALID_DATE` | error | `issueDate` / `dueDate` cannot be parsed by any of the accepted formats |
| `DATE_ORDER` | error | `dueDate < issueDate` |
| `TOTAL_MISMATCH` | error | `total` ≠ `subtotal + tax − discount` (within ±0.01) |
| `LINE_ITEM_MATH` | error | A line item's `total` ≠ `quantity × unitPrice` (within ±0.01) |
| `DUPLICATE_DOCUMENT_NUMBER` | error | Another doc owned by the same user has the same `documentNumber` |
| `TAXABLE_TAX_RATE_MISMATCH` | warning | The raw text mentions both *taxable* and *tax rate* but the implied tax does not match the recorded `tax` |

The exact wording and `field` references live in `backend/src/validator/index.js`.

---

## 6. File-upload pipeline

```
multer (disk, tmp)
   │
   ▼
extension whitelist  ── reject .exe/.docx/etc. with 400
   │
   ▼
read first 16 bytes  ── magic-byte check for .pdf/.png/.jpg/.jpeg
   │
   ▼
rename file with extension (extractors switch on it)
   │
   ▼
extract():
   .pdf  → pdf-parse → regex parser
   .png/.jpg → sharp → tesseract.js OCR → regex parser
   .csv  → csv-parse → table parser
   .txt  → regex parser
   │
   ▼
validate(extracted)  +  duplicate check vs user's existing documentNumbers
   │
   ▼
Mongo insert with status = error?'needs_review':'validated'
   │
   ▼
Return DocumentDetail to client. Temp file always unlinked (try/finally).
```

Hard limits enforced (see `backend/src/config/constants.js`):

| Constant | Value |
|---|---|
| `MAX_PDF_PAGES` | 200 |
| `MAX_IMAGE_PIXELS` | 40 000 000 |
| `MAX_CSV_ROWS` | 50 000 |
| `MAX_CSV_CELL_LEN` | 10 000 |
| `MAX_UPLOAD_SIZE` | 10 MB |
| `MAX_REQUEST_BODY_BYTES` | 15 MB |

---

## 7. Rate limits

`express-rate-limit`, per-IP (proxy-trusted).

| Limiter | Window | Max | Routes |
|---|---|---|---|
| `authLimiter` | 1 min | 5 prod / 100 dev | `/auth/register`, `/auth/login` |
| `refreshLimiter` | 1 min | 30 | `/auth/refresh` |
| `emailChangeLimiter` | 1 hour | 3 | `/auth/change-email` |
| `passwordChangeLimiter` | 1 hour | 5 | `/auth/change-password` |
| `uploadLimiter` | 1 min | 30 | `POST /documents` |
| `defaultLimiter` | 1 min | 120 | `GET /documents`, `GET /documents/:id`, `GET /dashboard` |
| `mutationLimiter` | 1 min | 60 | PATCH/POST/DELETE on `/documents/...` |

---

## 8. Error format & HTTP status codes

All errors share one shape:

```json
{ "detail": "Human-readable message" }
```

Status-code conventions:

| Code | Meaning |
|---|---|
| `200` / `201` / `204` | Success |
| `400` | Validation error / malformed input |
| `401` | Not authenticated, bad credentials, expired token |
| `403` | CSRF token missing / mismatched |
| `404` | Document not found *or* not owned by the caller (no enumeration) |
| `413` | Request body / upload too large |
| `429` | Rate-limited |
| `500` | Unhandled — message is masked to `Internal server error`; details only logged |

For documents, the service throws `httpError(status, msg)` and the route only forwards the message on 4xx — 5xx stays generic to avoid leaking internals.

---

## 9. Frontend documentation

### Tech overview

- **Angular 18** with **standalone components** and **signals**.
- Bootstrapped in `src/main.ts` via `bootstrapApplication`, providing the router and `HttpClient` with `withFetch()` + `authInterceptor`.
- Routes are defined in `src/app/app.routes.ts` using **lazy `loadComponent`** for every page.

### Project layout

```
frontend/src/app
├── app.component.ts              shell
├── app.routes.ts                 lazy routes + auth guard
├── core
│   ├── guards/auth.guard.ts      hydrates auth state, redirects to /login
│   ├── interceptors/auth.interceptor.ts
│   │                             attaches credentials + CSRF header,
│   │                             auto-refreshes on 401 and retries (except for SAFE_PATHS)
│   └── services
│       ├── api.service.ts        thin HttpClient wrapper, fully typed
│       └── auth.service.ts       signal-based auth state
├── features
│   ├── auth/pages
│   │   ├── login-page.component.ts
│   │   └── register-page.component.ts
│   ├── dashboard/pages/dashboard-page.component.ts
│   ├── documents/pages/document-detail-page.component.ts
│   ├── upload/pages/upload-page.component.ts
│   └── profile/pages/profile-page.component.ts
└── shared/components/layout/layout.component.ts
```

### Routes

| Path | Component | Guard |
|---|---|---|
| `/login` | `LoginPageComponent` | none |
| `/register` | `RegisterPageComponent` | none |
| `/` | `DashboardPageComponent` | `authGuard` |
| `/upload` | `UploadPageComponent` | `authGuard` |
| `/profile` | `ProfilePageComponent` | `authGuard` |
| `/documents/:id` | `DocumentDetailPageComponent` | `authGuard` |
| `**` | redirect to `/` | — |

### Auth state

`AuthService` exposes two signals:

```ts
isAuthenticated: WritableSignal<boolean | null>   // null = not yet checked
profile:         WritableSignal<UserProfile | null>
```

`ensureChecked()` is called by the route guard. To avoid a noisy `401` on first paint for anonymous visitors, it short-circuits to `false` if there's no `csrf_token` cookie at all, otherwise it calls `/api/auth/me`.

### HTTP interceptor

`auth.interceptor.ts` does three things on every request:

1. Sets `withCredentials: true` so cookies are sent.
2. Reads `csrf_token` from `document.cookie` and adds the `X-CSRF-Token` header on any non-`GET/HEAD/OPTIONS` request.
3. On a `401` response, if the URL is **not** in `SAFE_PATHS` (`/auth/login`, `/auth/register`, `/auth/refresh`, `/auth/logout`, `/auth/change-email`, `/auth/change-password`), it calls `/auth/refresh` and retries the original request once. If refresh fails, it clears auth state and redirects to `/login`.

This means components can fire normal HTTP calls without thinking about token expiry — the interceptor handles it.

### `ApiService` surface (typed)

| Method | Verb + URL | Returns |
|---|---|---|
| `getStats()` | `GET /api/dashboard` | `DashboardStats` |
| `login(payload)` | `POST /api/auth/login` | `{ detail }` |
| `register(payload)` | `POST /api/auth/register` | `{ id, email }` |
| `logout()` | `POST /api/auth/logout` | `{ detail }` |
| `refresh()` | `POST /api/auth/refresh` | `{ detail }` |
| `getProfile()` | `GET /api/auth/me` | `UserProfile` |
| `changeEmail(payload)` | `POST /api/auth/change-email` | `UserProfile` |
| `changePassword(payload)` | `POST /api/auth/change-password` | `{ detail }` |
| `listDocuments(page,limit,status?)` | `GET /api/documents` | `PaginatedResponse<DocumentSummary>` |
| `getDocumentById(id)` | `GET /api/documents/:id` | `DocumentDetail` |
| `uploadDocument(formData)` | `POST /api/documents` | `DocumentDetail` |
| `updateDocument(id, payload)` | `PATCH /api/documents/:id` | `DocumentDetail` |
| `confirmDocument(id)` | `POST /api/documents/:id/confirm` | `DocumentDetail` |
| `deleteDocument(id)` | `DELETE /api/documents/:id` | `void` |
| `bulkDeleteDocuments(ids)` | `POST /api/documents/bulk-delete` | `void` |

All call `withCredentials: true`; the interceptor adds the CSRF header.

### Page-by-page behaviour

#### `LoginPageComponent` (`/login`)
Email + password form. On success calls `auth.markAuthenticated()` and navigates to `/`. Surfaces server `detail` on error.

#### `RegisterPageComponent` (`/register`)
Same shape; on success either auto-redirects to login or logs in directly (depending on the component implementation — see source).

#### `DashboardPageComponent` (`/`)
- Calls `getStats()` to render the four headline numbers (total docs, status counts, currency totals, open issue count).
- Calls `listDocuments()` with pagination + status filter.
- Provides bulk-select + bulk-delete via `bulkDeleteDocuments`.

#### `UploadPageComponent` (`/upload`)
Single-file picker → `FormData` → `uploadDocument()`. Shows the resulting status (`validated` / `needs_review`) and links to the detail page.

#### `DocumentDetailPageComponent` (`/documents/:id`)
- Loads via `getDocumentById(id)`.
- Editable fields backed by reactive forms; **save → `updateDocument()`** which re-validates server-side and returns the new `issues` list.
- **Confirm** → `confirmDocument(id)`; the button is enabled only when there are no error-severity issues.
- **Reject** → `updateDocument(id, { status: 'rejected' })` (terminal).
- **Delete** → `deleteDocument(id)`.
- Shows `rawText` for OCR/PDF debugging.

#### `ProfilePageComponent` (`/profile`)
Two forms — change email and change password — both calling the corresponding API methods. On success the user is logged out of *all* devices because the backend revokes the refresh-token family.

#### `LayoutComponent` (shared)
Top-level chrome with nav links (Dashboard, Upload, Profile) and a logout button that calls `auth.logout()`.

### Production build

`environment.prod.ts` sets `apiBaseUrl = ''` so the SPA hits **same-origin `/api/*`**. nginx (`frontend/nginx.conf`) proxies that path to the backend container.

For a Cloud Run split-origin deployment, set `apiBaseUrl` to the backend service URL and configure CORS + cookie `sameSite: 'none'; Secure` accordingly (see the README's deployment section).

### Local dev

- Backend on `:8000`, frontend on `:3100` (`ng serve --port 3100`).
- `environment.ts` has `apiBaseUrl: 'http://localhost:8000'`. CORS is allowed from `:3100` by default. Cookies are sent thanks to `withCredentials: true`.

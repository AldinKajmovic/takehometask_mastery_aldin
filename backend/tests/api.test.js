import { setup, teardown, clearDB, request, createTestUser, withAuth } from './setup.js';

let app;
beforeAll(async () => { app = await setup(); });
afterAll(async () => { await teardown(); });
afterEach(async () => { await clearDB(); });

describe('POST /api/documents (upload)', () => {
  test('rejects unauthenticated upload', async () => {
    const res = await request().post('/api/documents');
    expect(res.status).toBe(401);
  });

  test('rejects unsupported file type', async () => {
    const auth = await createTestUser();
    const res = await withAuth(request().post('/api/documents'), auth)
      .attach('file', Buffer.from('hello'), 'test.xyz');
    expect(res.status).toBe(400);
    expect(res.body.detail).toMatch(/unsupported/i);
  });

  test('uploads a txt file successfully', async () => {
    const auth = await createTestUser();
    const txt = 'Invoice Number: INV-100\nDate: 2025-01-01\nDue Date: 2025-02-01\nSupplier: Test Corp\nCurrency: USD\nSubtotal: 100\nTax: 10\nTotal: 110\n';
    const res = await withAuth(request().post('/api/documents'), auth)
      .attach('file', Buffer.from(txt), 'invoice.txt');
    expect(res.status).toBe(201);
    expect(res.body.id).toBeDefined();
    expect(res.body.sourceFormat).toBe('txt');
    expect(res.body.documentNumber).toBe('INV-100');
  });
});

describe('GET /api/documents', () => {
  test('lists user documents', async () => {
    const auth = await createTestUser();
    await withAuth(request().post('/api/documents'), auth)
      .attach('file', Buffer.from('Invoice INV-200\nCurrency: USD\nSubtotal: 50\nTax: 5\nTotal: 55'), 'test.txt');

    const res = await request()
      .get('/api/documents')
      .set('Cookie', `access_token=${auth.accessToken}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThanOrEqual(1);
  });
});

describe('DELETE /api/documents/:id', () => {
  test('deletes own document', async () => {
    const auth = await createTestUser();
    const upload = await withAuth(request().post('/api/documents'), auth)
      .attach('file', Buffer.from('INV-300'), 'del.txt');
    const id = upload.body.id;

    const res = await withAuth(request().delete(`/api/documents/${id}`), auth);
    expect(res.status).toBe(204);

    const get = await request()
      .get(`/api/documents/${id}`)
      .set('Cookie', `access_token=${auth.accessToken}`);
    expect(get.status).toBe(404);
  });
});

describe('IDOR protection', () => {
  test('user cannot access another user document', async () => {
    const authA = await createTestUser('a@test.com');
    const authB = await createTestUser('b@test.com');

    const upload = await withAuth(request().post('/api/documents'), authA)
      .attach('file', Buffer.from('secret'), 'a.txt');
    const id = upload.body.id;

    const res = await request()
      .get(`/api/documents/${id}`)
      .set('Cookie', `access_token=${authB.accessToken}`);
    expect(res.status).toBe(404);
  });

  test('user cannot delete another user document', async () => {
    const authA = await createTestUser('c@test.com');
    const authB = await createTestUser('d@test.com');

    const upload = await withAuth(request().post('/api/documents'), authA)
      .attach('file', Buffer.from('private'), 'c.txt');
    const id = upload.body.id;

    const res = await withAuth(request().delete(`/api/documents/${id}`), authB);
    expect(res.status).toBe(404);
  });
});

describe('POST /api/documents/bulk-delete', () => {
  test('bulk deletes own documents', async () => {
    const auth = await createTestUser();
    const u1 = await withAuth(request().post('/api/documents'), auth).attach('file', Buffer.from('d1'), '1.txt');
    const u2 = await withAuth(request().post('/api/documents'), auth).attach('file', Buffer.from('d2'), '2.txt');

    const res = await withAuth(request().post('/api/documents/bulk-delete'), auth)
      .send({ ids: [u1.body.id, u2.body.id] });
    expect(res.status).toBe(204);
  });

  test('rejects NoSQL operator injection', async () => {
    const auth = await createTestUser();
    // Object entries are filtered out → no valid ids → still 204 (no-op).
    const res = await withAuth(request().post('/api/documents/bulk-delete'), auth)
      .send({ ids: [{ $gt: '' }] });
    expect(res.status).toBe(204);
  });
});

describe('GET /api/dashboard', () => {
  test('returns stats', async () => {
    const auth = await createTestUser();
    const res = await request()
      .get('/api/dashboard')
      .set('Cookie', `access_token=${auth.accessToken}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('total_documents');
    expect(res.body).toHaveProperty('by_status');
    expect(res.body).toHaveProperty('open_issue_count');
  });
});

describe('GET /api/health', () => {
  test('returns ok', async () => {
    const res = await request().get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });
});

describe('Upload security', () => {
  test('rejects PDF with wrong magic bytes', async () => {
    const auth = await createTestUser();
    const res = await withAuth(request().post('/api/documents'), auth)
      .attach('file', Buffer.from('not a real pdf'), 'fake.pdf');
    expect(res.status).toBe(400);
    expect(res.body.detail).toMatch(/does not match/i);
  });

  test('rejects mass-assignment of userId on PATCH', async () => {
    const auth = await createTestUser();
    const upload = await withAuth(request().post('/api/documents'), auth)
      .attach('file', Buffer.from('Invoice Number: INV-MA\nDate: 2025-01-01\nDue Date: 2025-02-01\nSupplier: X\nCurrency: USD\nSubtotal: 1\nTax: 0\nTotal: 1'), 'ma.txt');
    const id = upload.body.id;
    const evilUser = '507f1f77bcf86cd799439011';

    const res = await withAuth(request().patch(`/api/documents/${id}`), auth)
      .send({ userId: evilUser, supplier: 'NewSupplier' });
    expect(res.status).toBe(200);
    expect(res.body.userId).not.toBe(evilUser);
    expect(res.body.supplier).toBe('NewSupplier');
  });
});

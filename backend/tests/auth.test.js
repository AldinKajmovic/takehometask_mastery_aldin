import { setup, teardown, clearDB, request, createTestUser, extractCookies } from './setup.js';

beforeAll(async () => { await setup(); });
afterAll(async () => { await teardown(); });
afterEach(async () => { await clearDB(); });

describe('Register', () => {
  test('creates user', async () => {
    const res = await request().post('/api/auth/register').send({ email: 'a@test.com', password: 'pass1234' });
    expect(res.status).toBe(201);
    expect(res.body.email).toBe('a@test.com');
  });
  test('rejects duplicate', async () => {
    await createTestUser('dup@test.com');
    const res = await request().post('/api/auth/register').send({ email: 'dup@test.com', password: 'pass1234' });
    expect(res.status).toBe(400);
  });
  test('rejects short password', async () => {
    const res = await request().post('/api/auth/register').send({ email: 'x@test.com', password: 'short' });
    expect(res.status).toBe(400);
  });
});

describe('Login', () => {
  test('sets cookies on success', async () => {
    await createTestUser('l@test.com', 'pass1234');
    const res = await request().post('/api/auth/login').send({ email: 'l@test.com', password: 'pass1234' });
    expect(res.status).toBe(200);
    const c = extractCookies(res);
    expect(c.access_token).toBeDefined();
    expect(c.refresh_token).toBeDefined();
    expect(c.csrf_token).toBeDefined();
  });
  test('rejects wrong password', async () => {
    await createTestUser('l2@test.com', 'pass1234');
    const res = await request().post('/api/auth/login').send({ email: 'l2@test.com', password: 'wrong' });
    expect(res.status).toBe(401);
  });
});

describe('Me', () => {
  test('returns user with valid token', async () => {
    const { accessToken } = await createTestUser('me@test.com');
    const res = await request().get('/api/auth/me').set('Cookie', `access_token=${accessToken}`);
    expect(res.status).toBe(200);
    expect(res.body.email).toBe('me@test.com');
  });
  test('rejects no token', async () => {
    const res = await request().get('/api/auth/me');
    expect(res.status).toBe(401);
  });
});

describe('Refresh', () => {
  test('rotates tokens', async () => {
    await createTestUser('r@test.com', 'pass1234');
    const login = await request().post('/api/auth/login').send({ email: 'r@test.com', password: 'pass1234' });
    const c = extractCookies(login);
    const res = await request().post('/api/auth/refresh').set('Cookie', `refresh_token=${c.refresh_token}`);
    expect(res.status).toBe(200);
    const nc = extractCookies(res);
    expect(nc.refresh_token).not.toBe(c.refresh_token);
  });
  test('replay detection', async () => {
    await createTestUser('rp@test.com', 'pass1234');
    const login = await request().post('/api/auth/login').send({ email: 'rp@test.com', password: 'pass1234' });
    const old = extractCookies(login);
    await request().post('/api/auth/refresh').set('Cookie', `refresh_token=${old.refresh_token}`);
    const replay = await request().post('/api/auth/refresh').set('Cookie', `refresh_token=${old.refresh_token}`);
    expect(replay.status).toBe(401);
  });
});

describe('Change password', () => {
  test('works with correct old password', async () => {
    const { accessToken, csrfToken } = await createTestUser('cp@test.com', 'oldpass12');
    const res = await request().post('/api/auth/change-password')
      .set('Cookie', [`access_token=${accessToken}`, `csrf_token=${csrfToken}`].join('; '))
      .set('X-CSRF-Token', csrfToken)
      .send({ old_password: 'oldpass12', new_password: 'newpass12', confirm_password: 'newpass12' });
    expect(res.status).toBe(200);
  });
  test('rejects wrong old password', async () => {
    const { accessToken, csrfToken } = await createTestUser('cp2@test.com', 'oldpass12');
    const res = await request().post('/api/auth/change-password')
      .set('Cookie', [`access_token=${accessToken}`, `csrf_token=${csrfToken}`].join('; '))
      .set('X-CSRF-Token', csrfToken)
      .send({ old_password: 'wrong', new_password: 'newpass12', confirm_password: 'newpass12' });
    expect(res.status).toBe(400);
  });
});

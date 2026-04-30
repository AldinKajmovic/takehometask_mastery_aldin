import supertest from 'supertest';
import { createApp } from '../src/createApp.js';

function appWith(origins) {
  const prev = process.env.CORS_ORIGINS;
  process.env.CORS_ORIGINS = origins;
  const app = createApp();
  process.env.CORS_ORIGINS = prev;
  return app;
}

describe('CORS configuration', () => {
  test('allows the docker-compose proxy origin (3100)', async () => {
    const app = appWith('http://localhost:3100,http://localhost:3000');
    const res = await supertest(app)
      .options('/api/auth/login')
      .set('Origin', 'http://localhost:3100')
      .set('Access-Control-Request-Method', 'POST');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3100');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  test('allows the Angular dev-server origin (3000)', async () => {
    const app = appWith('http://localhost:3100,http://localhost:3000');
    const res = await supertest(app)
      .options('/api/auth/login')
      .set('Origin', 'http://localhost:3000')
      .set('Access-Control-Request-Method', 'POST');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  test('does not echo a disallowed origin', async () => {
    const app = appWith('http://localhost:3100,http://localhost:3000');
    const res = await supertest(app)
      .options('/api/auth/login')
      .set('Origin', 'http://evil.example.com')
      .set('Access-Control-Request-Method', 'POST');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});

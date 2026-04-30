/**
 * Test setup — in-memory MongoDB via mongodb-memory-server.
 * Each test file imports { setup, teardown, getApp, createTestUser, loginTestUser }.
 */
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import supertest from 'supertest';
import { createApp } from '../src/createApp.js';
import User from '../src/models/User.js';
import { hashPassword, createAccessToken, generateCsrfToken } from '../src/middleware/auth.js';

let mongod;
let app;

export async function setup() {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  await mongoose.connect(uri);
  app = createApp();
  return app;
}

export async function teardown() {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
}

export async function clearDB() {
  const collections = mongoose.connection.collections;
  for (const key in collections) {
    await collections[key].deleteMany({});
  }
}

export function getApp() {
  return app;
}

export function request() {
  return supertest(app);
}

/**
 * Create a test user and return { user, accessToken, csrfToken }.
 */
export async function createTestUser(email = 'test@example.com', password = 'password123') {
  const user = await User.create({
    email,
    hashedPassword: await hashPassword(password),
  });
  const accessToken = createAccessToken({ sub: String(user._id) });
  const csrfToken = generateCsrfToken();
  return { user, accessToken, csrfToken };
}

/**
 * Decorate a supertest request with auth cookies + CSRF header.
 */
export function withAuth(req, { accessToken, csrfToken }) {
  return req
    .set('Cookie', [`access_token=${accessToken}`, `csrf_token=${csrfToken}`].join('; '))
    .set('X-CSRF-Token', csrfToken);
}

/**
 * Login a test user via the API and return the response (with cookies).
 */
export async function loginTestUser(email = 'test@example.com', password = 'password123') {
  const res = await supertest(app)
    .post('/api/auth/login')
    .send({ email, password });
  return res;
}

/**
 * Helper to extract cookies from a supertest response.
 */
export function extractCookies(res) {
  const cookies = {};
  const setCookieHeaders = res.headers['set-cookie'] || [];
  for (const header of setCookieHeaders) {
    const [nameVal] = header.split(';');
    const [name, ...valParts] = nameVal.split('=');
    cookies[name.trim()] = valParts.join('=');
  }
  return cookies;
}

/**
 * Express application entry point.
 * Imports the app factory and starts the server with MongoDB.
 */
import 'dotenv/config';
import connectDB from './config/db.js';
import { createApp } from './createApp.js';

const app = createApp();
const PORT = parseInt(process.env.PORT || '8000', 10);

async function start() {
  await connectDB();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start:', err);
  process.exit(1);
});

export default app;


// Entry point for DirectAdmin / cPanel Node.js hosting (Passenger).
// Build first with "npm run build", then set this file as the startup file.
process.env.NODE_ENV = process.env.NODE_ENV || 'production';

import('./dist-server/server.js').catch((err) => {
  console.error('Failed to start BazarAra server:', err);
  process.exit(1);
});

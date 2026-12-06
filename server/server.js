const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '..', '.env') });

const app = require('./app');
const { connectDB } = require('./config/db');

const PORT = Number(process.env.PORT) || 5000;

async function startServer() {
  if (!process.env.JWT_SECRET) {
    console.error('Error: JWT_SECRET is missing in .env. Copy .env.example to .env and set a secret key.');
    process.exit(1);
  }

  try {
    await connectDB(process.env.MONGODB_URI);
  } catch (err) {
    console.error('Failed to connect to MongoDB Atlas:', err.message);
    console.error('Check your MONGODB_URI in .env and ensure your IP is whitelisted in MongoDB Atlas Network Access.');
    process.exit(1);
  }

  const server = app.listen(PORT, () => {
    console.log(`TaskFlow server running at http://localhost:${PORT}`);
  });

  const shutdown = () => {
    console.log('\nShutting down TaskFlow server...');
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer();

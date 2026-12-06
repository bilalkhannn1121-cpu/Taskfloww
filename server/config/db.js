const mongoose = require('mongoose');

/**
 * Connect to MongoDB Atlas using Mongoose.
 * @param {string} mongoUri
 */
async function connectDB(mongoUri) {
  if (!mongoUri || mongoUri.includes('<username>') || mongoUri.includes('<password>')) {
    throw new Error(
      'MONGODB_URI is missing or still uses placeholder values. Update .env with your MongoDB Atlas connection string.'
    );
  }

  mongoose.set('strictQuery', true);

  const conn = await mongoose.connect(mongoUri, {
    serverSelectionTimeoutMS: 10000
  });

  console.log(`MongoDB Atlas connected: ${conn.connection.host}/${conn.connection.name}`);
  return conn;
}

module.exports = { connectDB };

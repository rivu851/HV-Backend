import mongoose from 'mongoose';

mongoose.connection.on('connected', () => console.info('MongoDB connected'));
mongoose.connection.on('disconnected', () =>
  console.warn('MongoDB disconnected'),
);
mongoose.connection.on('error', () =>
  console.error('MongoDB connection error'),
);

export async function connectDB(uri, options = {}) {
  try {
    await mongoose.connect(uri, {
      connectTimeoutMS: 10000,
      serverSelectionTimeoutMS: 10000,
      ...options,
    });
  } catch {
    throw new Error('Initial MongoDB connection failed');
  }
}

export function isDatabaseReady() {
  return mongoose.connection.readyState === 1;
}

export function closeDB() {
  return mongoose.disconnect();
}

import { closeDB, connectDB } from '../config/db.js';
import { loadEnv } from '../config/env.js';
import User from '../models/User.js';
import { ensureIndexes } from '../utils/ensureIndexes.js';
import { hashPassword } from '../utils/passwordUtils.js';
import { seedBody } from '../validations/authValidation.js';

try {
  const config = loadEnv();
  const result = seedBody.safeParse({
    name: process.env.ADMIN_NAME,
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
  });
  if (!result.success) {
    console.error(
      'Set valid ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD in the process environment',
    );
    process.exitCode = 1;
  } else {
    const { name, email, password } = result.data;
    await connectDB(config.MONGODB_URI);
    await ensureIndexes(User);
    if (await User.exists({ email })) {
      console.info(
        'An account with that email already exists. No changes made.',
      );
    } else {
      await User.create({
        name,
        email,
        password: await hashPassword(password, config.BCRYPT_SALT_ROUNDS),
        role: 'SUPER_ADMIN',
      });
      console.info('Super administrator created');
    }
  }
} catch (error) {
  if (error?.code === 11000) {
    console.info('An account with that email already exists. No changes made.');
  } else {
    console.error(
      'Administrator setup failed. Check MongoDB connectivity and environment configuration.',
    );
    process.exitCode = 1;
  }
} finally {
  await closeDB();
}

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import mongoose from 'mongoose';

export default async function setup({ provide }) {
  const portProbe = createServer().listen(0, '127.0.0.1');
  await once(portProbe, 'listening');
  const { port } = portProbe.address();
  portProbe.close();
  await once(portProbe, 'close');

  const temporaryRoot = await realpath(tmpdir());
  const directory = await mkdtemp(join(temporaryRoot, 'hv-mongo-'));
  const child = spawn(
    process.env.TEST_MONGOD_BINARY || 'mongod',
    [
      '--dbpath',
      directory,
      '--port',
      String(port),
      '--bind_ip',
      '127.0.0.1',
      '--replSet',
      'hv-tests',
      '--logpath',
      join(directory, 'mongod.log'),
    ],
    { stdio: 'ignore', windowsHide: true },
  );
  let spawnError;
  let closed = false;
  child.on('error', (error) => {
    spawnError = error;
  });
  const stopped = new Promise((resolve) =>
    child.once('close', () => {
      closed = true;
      resolve();
    }),
  );
  async function cleanup() {
    if (!closed && child.pid) child.kill();
    await stopped;
    const resolved = await realpath(directory);
    if (
      dirname(resolved) !== temporaryRoot ||
      !basename(resolved).startsWith('hv-mongo-')
    ) {
      throw new Error('Unexpected MongoDB test directory');
    }
    await rm(resolved, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  }

  const base = 'mongodb://127.0.0.1:' + port;
  let admin;
  try {
    for (let attempt = 0; ; attempt += 1) {
      if (spawnError)
        throw new Error(
          'Could not start mongod. Install MongoDB or set TEST_MONGOD_BINARY.',
          { cause: spawnError },
        );
      if (closed)
        throw new Error('The isolated mongod process exited during startup');
      admin = new mongoose.mongo.MongoClient(base + '/?directConnection=true', {
        serverSelectionTimeoutMS: 1000,
      });
      try {
        await admin.connect();
        await admin.db('admin').command({
          replSetInitiate: {
            _id: 'hv-tests',
            members: [{ _id: 0, host: 'localhost:' + port }],
          },
        });
        break;
      } catch (error) {
        if (error.codeName === 'AlreadyInitialized') break;
        await admin.close();
        if (
          !(error instanceof mongoose.mongo.MongoServerSelectionError) ||
          attempt === 24
        ) {
          throw new Error('Could not initialize isolated mongod', {
            cause: error,
          });
        }
        await delay(100);
      }
    }
    for (let attempt = 0; ; attempt += 1) {
      const hello = await admin.db('admin').command({ hello: 1 });
      if (hello.isWritablePrimary) break;
      if (attempt === 120)
        throw new Error('The isolated replica set did not elect a primary');
      await delay(100);
    }
    provide('replicaSetBase', base);
  } catch (error) {
    const log = await readFile(join(directory, 'mongod.log'), 'utf8').catch(
      () => '',
    );
    if (log) console.error(log.trimEnd().split('\n').slice(-5).join('\n'));
    await admin?.close();
    await cleanup();
    throw error;
  }
  await admin.close();
  return cleanup;
}

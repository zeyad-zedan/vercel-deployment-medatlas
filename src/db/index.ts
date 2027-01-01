import 'dotenv/config';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

const connectionUrl = (env: NodeJS.ProcessEnv) => {
  if (env.DATABASE_URL?.trim()) return env.DATABASE_URL.trim();
  if (!env.POSTGRES_URL?.trim()) return undefined;
  const url = new URL(env.POSTGRES_URL);
  if (url.hostname.endsWith('.pooler.supabase.com') || url.hostname.endsWith('.supabase.co')) {
    url.searchParams.set('sslmode', 'verify-full');
    url.searchParams.set('sslrootcert', resolve('assets/supabase-prod-ca.crt'));
  }
  return url.toString();
};

export const isDatabaseConfigured = (
  env: NodeJS.ProcessEnv = process.env
): boolean => {
  if (connectionUrl(env)) {
    return true;
  }
  return Boolean(
    env.SQL_HOST &&
    env.SQL_USER &&
    env.SQL_PASSWORD &&
    env.SQL_DB_NAME
  );
};

export const createPool = () => {
  if (!global._postgresPool) {
    const url = connectionUrl(process.env);
    const isCloudDb = url && !url.includes('localhost') && !url.includes('127.0.0.1');

    const parsedPoolMax = Number(process.env.PG_POOL_MAX);
    const maxConnections = Number.isFinite(parsedPoolMax) && parsedPoolMax > 0
      ? Math.max(3, Math.min(20, Math.floor(parsedPoolMax)))
      : 6;

    const poolConfig = url
      ? {
          connectionString: url,
          max: maxConnections,
          idleTimeoutMillis: 10000,
          connectionTimeoutMillis: 10000,
          ssl: isCloudDb ? { rejectUnauthorized: false } : undefined,
        }
      : {
          host: process.env.SQL_HOST,
          user: process.env.SQL_USER,
          password: process.env.SQL_PASSWORD,
          database: process.env.SQL_DB_NAME,
          max: 5,
          idleTimeoutMillis: 10000,
          connectionTimeoutMillis: 10000,
          ssl: process.env.SQL_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
        };

    global._postgresPool = new Pool(poolConfig);

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err?.message || err);
    });
  }
  return global._postgresPool;
};

export const pool = createPool();

export const db = drizzle(pool, { schema });
export * from './schema.ts';

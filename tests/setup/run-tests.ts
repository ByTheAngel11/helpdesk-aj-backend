import { spawnSync } from 'node:child_process';
import { config } from 'dotenv';
import { resolve } from 'node:path';

config({
  path: resolve(process.cwd(), '.env.test'),
  override: true
});

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('DATABASE_URL no está configurada');
}

const database = new URL(databaseUrl);

if (
  database.pathname !== '/helpdeskaj_test' ||
  process.env.NODE_ENV !== 'test'
) {
  throw new Error('Se requiere una base de datos de pruebas');
}

function run(command: string): void {
  const result = spawnSync(command, {
    shell: true,
    stdio: 'inherit',
    env: process.env
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

run('npx prisma migrate reset --force --skip-seed --skip-generate');
run('npx tsx prisma/seed.ts');
run('npx tsx --test tests/integration/core.test.ts');
run('npx tsx --test tests/integration/notifications.test.ts');
run('npm run test:unit');
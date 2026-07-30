#!/usr/bin/env node
import { spawnSync } from 'node:child_process';

const COMPOSE_FILE = 'infra/compose/docker-compose.yml';
const DEFAULT_DATABASE_URL =
  'postgresql://postgres:postgres@localhost:15432/bzk';

// Podman first: this environment's actual local runtime. Docker is still
// supported as a fallback for anyone using Docker Desktop instead -- the
// compose file works unchanged with either.
const COMPOSE_CANDIDATES = ['podman compose', 'docker compose'];

// Each call passes the full command line as a single string with shell: true,
// rather than shell: true plus a separate args array -- Node warns (DEP0190)
// that combining the two concatenates arguments without escaping them. Every
// command here is a fixed literal, never derived from user input.
function run(commandLine, options = {}) {
  const result = spawnSync(commandLine, {
    stdio: 'inherit',
    shell: true,
    ...options,
  });

  if (result.error) {
    console.error(
      `db:setup: failed to run \`${commandLine}\`: ${result.error.message}`,
    );
    process.exit(1);
  }

  if (result.status !== 0) {
    console.error(
      `db:setup: \`${commandLine}\` exited with code ${result.status}`,
    );
    process.exit(result.status ?? 1);
  }
}

function detectComposeCommand() {
  for (const candidate of COMPOSE_CANDIDATES) {
    const result = spawnSync(`${candidate} version`, {
      stdio: 'ignore',
      shell: true,
    });
    if (result.status === 0) {
      return candidate;
    }
  }
  return null;
}

const compose = detectComposeCommand();

if (!compose) {
  console.error(
    'db:setup: no working Compose-compatible tool found (tried `podman compose` and `docker compose`).\n' +
      'Install Podman or Docker Desktop and make sure it is running, then try again.',
  );
  process.exit(1);
}

console.log(`db:setup: using \`${compose}\``);

console.log('db:setup: starting Postgres, waiting for healthcheck...');
run(`${compose} -f ${COMPOSE_FILE} up -d --wait`);

const databaseUrl = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
const dbEnv = { ...process.env, DATABASE_URL: databaseUrl };

console.log('db:setup: applying migrations...');
run('npx prisma migrate deploy', { cwd: 'packages/db', env: dbEnv });

console.log('db:setup: generating the Prisma client...');
run('npx prisma generate', { cwd: 'packages/db', env: dbEnv });

console.log('db:setup: done.');

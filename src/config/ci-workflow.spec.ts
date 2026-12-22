import { readFileSync } from 'fs';
import { join } from 'path';

const WORKFLOW_PATH = join(process.cwd(), '.github', 'workflows', 'ci.yml');

const STATIC_REQUIRED_ENV_KEYS = [
  'DB_TYPE',
  'DB_HOST',
  'DB_PORT',
  'DB_USER',
  'DB_PASSWORD',
  'DB_DATABASE',
  'PORT',
  'API_CORS_ORIGIN',
  'EMAIL_FROM_NAME',
  'EMAIL_FROM_ADDRESS',
  'EMAIL_HOST',
  'EMAIL_PORT',
  'EMAIL_SECURE',
  'EMAIL_USER',
  'EMAIL_PASS',
  'OTP_TTL_MINUTES',
  'RATE_LIMIT_GLOBAL_MAX',
  'RATE_LIMIT_GLOBAL_WINDOW_SECONDS',
  'LOGIN_RATE_LIMIT_MAX',
  'LOGIN_RATE_LIMIT_WINDOW_SECONDS',
  'FORGOT_PASSWORD_RATE_LIMIT_MAX',
  'FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS',
  'REDIS_HOST',
  'REDIS_PORT',
  'REDIS_ROLE_CACHE_TTL_SECONDS',
  'REDIS_COMMAND_TIMEOUT_MS',
  'LOG_LEVEL',
  'HEALTH_CHECK_TIMEOUT_MS',
  'SERVICE_NAME',
  'NODE_ENV',
  'TRUST_PROXY',
  'DB_LOGGING',
];

const EPHEMERAL_JWT_KEYS = [
  'JWT_PUBLIC_ACCESS_TOKEN',
  'JWT_PRIVATE_ACCESS_TOKEN',
  'JWT_PUBLIC_REFRESH_TOKEN',
  'JWT_PRIVATE_REFRESH_TOKEN',
];

function extractTopLevelSection(content: string, sectionName: string): string {
  const lines = content.split(/\r?\n/);
  const startIndex = lines.findIndex((line) => line === `${sectionName}:`);
  if (startIndex === -1) {
    return '';
  }

  let endIndex = lines.length;
  for (let i = startIndex + 1; i < lines.length; i += 1) {
    if (/^[A-Za-z0-9_-]+:/.test(lines[i])) {
      endIndex = i;
      break;
    }
  }
  return lines.slice(startIndex, endIndex).join('\n');
}

describe('.github/workflows/ci.yml', () => {
  let workflow: string;

  beforeAll(() => {
    workflow = readFileSync(WORKFLOW_PATH, 'utf8');
  });

  it('configures push and pull_request triggers for main and development', () => {
    const onSection = extractTopLevelSection(workflow, 'on');

    expect(onSection).toMatch(/^\s{2}push:/m);
    expect(onSection).toMatch(/^\s{2}pull_request:/m);

    const pushBlock = onSection.split(/^\s{2}pull_request:/m)[0] ?? '';
    const prBlock = onSection.split(/^\s{2}pull_request:/m)[1] ?? '';

    expect(pushBlock).toMatch(/^\s{6}-\s+main\s*$/m);
    expect(pushBlock).toMatch(/^\s{6}-\s+development\s*$/m);
    expect(prBlock).toMatch(/^\s{6}-\s+main\s*$/m);
    expect(prBlock).toMatch(/^\s{6}-\s+development\s*$/m);
  });

  it('configures Node 22, yarn frozen lockfile, and postgres 16 health check', () => {
    expect(workflow).toMatch(/node-version:\s*['"]?22['"]?/);
    expect(workflow).toMatch(/cache:\s*['"]?yarn['"]?/);
    expect(workflow).toContain('yarn install --frozen-lockfile');
    expect(workflow).toMatch(/image:\s*postgres:16-alpine/);
    expect(workflow).toContain('pg_isready');
    expect(workflow).toContain('--health-cmd');
    expect(workflow).toContain('5432:5432');
    expect(workflow).toMatch(/image:\s*redis:alpine/);
    expect(workflow).toContain('redis-cli ping');
    expect(workflow).toContain('6379:6379');
  });

  it('sets required non-secret CI env vars and generates ephemeral RS256 keys', () => {
    for (const key of STATIC_REQUIRED_ENV_KEYS) {
      expect(workflow).toMatch(new RegExp(`^\\s{6}${key}:\\s+.+`, 'm'));
    }

    expect(workflow).toMatch(/^\s{6}LOG_LEVEL:\s+['"]?info['"]?\s*$/m);
    expect(workflow).toMatch(
      /^\s{6}HEALTH_CHECK_TIMEOUT_MS:\s+['"]?2000['"]?\s*$/m,
    );
    expect(workflow).toMatch(
      /^\s{6}SERVICE_NAME:\s+['"]?nest-base-api['"]?\s*$/m,
    );
    expect(workflow).toMatch(/^\s{6}NODE_ENV:\s+['"]?test['"]?\s*$/m);
    expect(workflow).toMatch(/^\s{6}TRUST_PROXY:\s+['"]?false['"]?\s*$/m);
    expect(workflow).toMatch(/^\s{6}DB_LOGGING:\s+['"]?false['"]?\s*$/m);

    expect(workflow).toContain('openssl genpkey');
    expect(workflow).toContain('RSA');
    expect(workflow).toContain('GITHUB_ENV');
    expect(workflow).not.toContain('BEGIN PRIVATE KEY');
    expect(workflow).not.toContain('BEGIN RSA PRIVATE KEY');

    for (const key of EPHEMERAL_JWT_KEYS) {
      expect(workflow).toContain(`${key}<<`);
    }
  });

  it('runs build, typecheck, lint:check, unit, and e2e commands', () => {
    const requiredCommands = [
      'yarn build',
      'yarn typecheck',
      'yarn lint:check',
      'yarn test --runInBand',
      'yarn test:e2e --runInBand',
    ];

    for (const command of requiredCommands) {
      expect(workflow).toMatch(
        new RegExp(
          `^\\s+run:\\s+${command.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`,
          'm',
        ),
      );
    }
  });
});

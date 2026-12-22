import { readFileSync } from 'fs';
import { join } from 'path';

const ROOT_DIR = process.cwd();
const DOCKERIGNORE_PATH = join(ROOT_DIR, '.dockerignore');
const DOCKERFILE_PATH = join(ROOT_DIR, 'Dockerfile');

function readDockerfileStages(content: string): string[] {
  return content.split(/(?=^FROM\s+)/m).filter((s) => s.trim().startsWith('FROM'));
}

function readNonCommentLines(content: string): string[] {
  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
}

it('container log pipeline > .dockerignore excludes secrets, build outputs, specs, tests, and logs', () => {
  const entries = readNonCommentLines(readFileSync(DOCKERIGNORE_PATH, 'utf8'));

  const requiredEntries = [
    'node_modules',
    'dist',
    '.git',
    '.env',
    '.env.*',
    '!.env.example',
    '.specs',
    'test',
    'coverage',
    'logs',
    '*.log',
    '*-debug.log*',
    'yarn-error.log*',
  ];

  for (const entry of requiredEntries) {
    expect(entries).toContain(entry);
  }
});

it('container log pipeline > Dockerfile uses multi-stage node:22-bookworm-slim with frozen yarn installs', () => {
  const dockerfile = readFileSync(DOCKERFILE_PATH, 'utf8');
  const fromLines = dockerfile
    .split(/\r?\n/)
    .filter((line) => line.startsWith('FROM '));

  expect(fromLines.length).toBeGreaterThanOrEqual(2);
  expect(fromLines[0]).toMatch(/^FROM\s+node:22-bookworm-slim\s+AS\s+builder$/);
  expect(fromLines[1]).toMatch(/^FROM\s+node:22-bookworm-slim\s+AS\s+runtime$/);

  const [builder, runtime] = readDockerfileStages(dockerfile);
  expect(builder).toContain('yarn install --frozen-lockfile');
  expect(builder).toContain('yarn build');
  expect(runtime).toContain('yarn install --production --frozen-lockfile');
});

it('container log pipeline > Dockerfile runtime stage runs as non-root node with NODE_ENV=production', () => {
  const dockerfile = readFileSync(DOCKERFILE_PATH, 'utf8');
  const [, runtime] = readDockerfileStages(dockerfile);

  expect(runtime).toMatch(/^ENV\s+NODE_ENV=production$/m);
  expect(runtime).toMatch(/^COPY\s+--from=builder\b[^\n]*\/app\/dist\s+\.\/dist$/m);
  expect(runtime).toMatch(/^USER\s+node$/m);
  expect(runtime).toMatch(/^EXPOSE\s+3000$/m);
  expect(runtime).toMatch(/^CMD\s+\["node",\s*"dist\/main"\]$/m);
});

it('container log pipeline > Dockerfile defines a Node fetch HEALTHCHECK targeting /health', () => {
  const dockerfile = readFileSync(DOCKERFILE_PATH, 'utf8');
  const normalized = dockerfile.replace(/\\\r?\n\s*/g, ' ');
  const healthcheckLine = normalized
    .split(/\r?\n/)
    .find((line) => line.startsWith('HEALTHCHECK '));

  expect(healthcheckLine).toBeDefined();
  expect(healthcheckLine).toContain('node -e');
  expect(healthcheckLine).toContain('fetch(');
  expect(healthcheckLine).toContain("process.env.PORT || '3000'");
  expect(healthcheckLine).toContain('/health');
  expect(healthcheckLine).toContain('r.ok ? 0 : 1');
  expect(healthcheckLine).toContain('.catch(() => process.exit(1))');
  expect(healthcheckLine).not.toMatch(/\b(curl|wget)\b/);
});

it('container log pipeline > Dockerfile copies no env, git, specs, or test directories', () => {
  const dockerfile = readFileSync(DOCKERFILE_PATH, 'utf8');
  const copyLines = dockerfile
    .split(/\r?\n/)
    .filter((line) => /^\s*(COPY|ADD)\s+/i.test(line));

  expect(copyLines.length).toBeGreaterThan(0);

  for (const line of copyLines) {
    expect(line).not.toMatch(/(?:^|\s)\.env(?:\.|\s|$)/);
    expect(line).not.toMatch(/(?:^|\s)\.git(?:\s|\/|$)/);
    expect(line).not.toMatch(/(?:^|\s)\.specs(?:\s|\/|$)/);
    expect(line).not.toMatch(/(?:^|\s)test(?:\s|\/|$)/);
    expect(line).not.toMatch(/COPY\s+\.\s+/);
  }
});

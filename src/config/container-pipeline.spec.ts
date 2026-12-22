import { readFileSync } from 'fs';
import { join } from 'path';

const ROOT_DIR = process.cwd();
const DOCKERIGNORE_PATH = join(ROOT_DIR, '.dockerignore');
const DOCKERFILE_PATH = join(ROOT_DIR, 'Dockerfile');
const COMPOSE_PATH = join(ROOT_DIR, 'docker-compose.yml');
const LOKI_CONFIG_PATH = join(
  ROOT_DIR,
  'docker',
  'observability',
  'loki-config.yml',
);
const ALLOY_CONFIG_PATH = join(
  ROOT_DIR,
  'docker',
  'observability',
  'alloy-config.alloy',
);

interface JsYamlModule {
  load(input: string): unknown;
}

// eslint-disable-next-line @typescript-eslint/no-var-requires
const yaml = require('js-yaml') as JsYamlModule;

interface ComposeLogging {
  driver?: string;
  options?: {
    'max-size'?: string;
    'max-file'?: string;
  };
}

interface ComposeService {
  image?: string;
  build?: { context?: string; dockerfile?: string } | string;
  restart?: string;
  env_file?: string[] | string;
  environment?: Record<string, string>;
  ports?: string[];
  volumes?: string[];
  depends_on?: Record<string, { condition?: string }>;
  labels?: Record<string, string>;
  healthcheck?: { test?: string[] | string };
  logging?: ComposeLogging;
  profiles?: string[];
}

interface ComposeConfig {
  version?: string;
  services?: Record<string, ComposeService>;
  volumes?: Record<string, unknown>;
}

function loadCompose(): ComposeConfig {
  return yaml.load(readFileSync(COMPOSE_PATH, 'utf8')) as ComposeConfig;
}

interface LokiConfig {
  auth_enabled?: boolean;
  schema_config?: {
    configs?: Array<{
      store?: string;
      object_store?: string;
      schema?: string;
    }>;
  };
  limits_config?: {
    allow_structured_metadata?: boolean;
    retention_period?: string;
    retention_stream?: Array<{
      selector?: string;
      priority?: number;
      period?: string;
    }>;
  };
  compactor?: {
    retention_enabled?: boolean;
    delete_request_store?: string;
  };
}

function loadLokiConfig(): LokiConfig {
  return yaml.load(readFileSync(LOKI_CONFIG_PATH, 'utf8')) as LokiConfig;
}

function extractAlloyLabelsBlocks(content: string): string[] {
  const withoutComments = content
    .split(/\r?\n/)
    .map((line) => line.replace(/\/\/.*$/, ''))
    .join('\n');
  const blocks: string[] = [];
  const regex = /stage\.labels\s*\{\s*values\s*=\s*\{([\s\S]*?)\}\s*\}/g;
  for (const match of withoutComments.matchAll(regex)) {
    if (match[1] !== undefined) {
      blocks.push(match[1]);
    }
  }
  return blocks;
}

function parseAlloyLabelKeys(valuesBlock: string): string[] {
  const keys: string[] = [];
  const regex = /"?([A-Za-z0-9_.-]+)"?\s*=\s*(?:"(?:\\.|[^"\\])*"|[^\s,}]+)/g;
  for (const match of valuesBlock.matchAll(regex)) {
    if (match[1]) {
      keys.push(match[1]);
    }
  }
  return keys;
}

function extractDockerfileCopyLines(content: string): string[] {
  const normalized = content.replace(/\\\r?\n\s*/g, ' ');
  return normalized
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^(COPY|ADD)\s+/i.test(line));
}

function parseDockerfileCopySources(line: string): string[] {
  let rest = line.trim().replace(/^(COPY|ADD)\s+/i, '');
  while (/^--[a-z-]+(?:=\S+)?\s+/i.test(rest)) {
    rest = rest.replace(/^--[a-z-]+(?:=\S+)?\s+/i, '');
  }
  const tokens = rest.split(/\s+/).filter((token) => token.length > 0);
  if (tokens.length < 2) {
    return tokens;
  }
  return tokens.slice(0, -1);
}

function normalizeDockerCopyPath(operand: string): string {
  const unquoted = operand.replace(/^["']|["']$/g, '');
  let normalized = unquoted;
  while (normalized.startsWith('./')) {
    normalized = normalized.slice(2);
  }
  if (normalized.length > 1) {
    normalized = normalized.replace(/\/+$/, '');
  }
  return normalized === '' ? '.' : normalized;
}

function isForbiddenDockerCopySource(source: string): boolean {
  const normalized = normalizeDockerCopyPath(source);
  if (normalized === '.') {
    return true;
  }
  return (
    normalized === '.env' ||
    normalized.startsWith('.env.') ||
    normalized === '.git' ||
    normalized.startsWith('.git/') ||
    normalized === '.specs' ||
    normalized.startsWith('.specs/') ||
    normalized === 'test' ||
    normalized.startsWith('test/')
  );
}

function assertNoForbiddenDockerfileCopies(dockerfile: string): void {
  const copyLines = extractDockerfileCopyLines(dockerfile);
  expect(copyLines.length).toBeGreaterThan(0);

  for (const line of copyLines) {
    const sources = parseDockerfileCopySources(line);
    expect(sources.length).toBeGreaterThan(0);
    for (const source of sources) {
      expect(isForbiddenDockerCopySource(source)).toBe(false);
    }
  }
}

function isPinnedImageRef(image: string): boolean {
  if (/@sha256:[a-f0-9]{64}$/i.test(image)) {
    return true;
  }
  const lastSegment = image.slice(image.lastIndexOf('/') + 1);
  const tagMatch = lastSegment.match(/:([A-Za-z0-9_][A-Za-z0-9_.-]*)$/);
  return Boolean(tagMatch && tagMatch[1] !== 'latest');
}

function readDockerfileStages(content: string): string[] {
  return content
    .split(/(?=^FROM\s+)/m)
    .filter((s) => s.trim().startsWith('FROM'));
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

  assertNoForbiddenDockerfileCopies(readFileSync(DOCKERFILE_PATH, 'utf8'));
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
  const runtimeCopyLines = extractDockerfileCopyLines(runtime);

  expect(runtime).toMatch(/^ENV\s+NODE_ENV=production$/m);
  expect(runtimeCopyLines).toHaveLength(2);
  expect(runtimeCopyLines[0]).toMatch(
    /^COPY\s+package\.json\s+yarn\.lock\s+\.\/$/,
  );
  expect(runtimeCopyLines[1]).toMatch(
    /^COPY\s+--from=builder(?:\s+--[a-z-]+=\S+)*\s+\/app\/dist\s+\.\/dist$/,
  );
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
  assertNoForbiddenDockerfileCopies(dockerfile);
});

it('container log pipeline > compose config parses cleanly via js-yaml with named volumes', () => {
  const compose = loadCompose();

  expect(compose.version).toBeUndefined();
  expect(compose.services).toBeDefined();
  expect(Object.keys(compose.volumes ?? {})).toEqual(
    expect.arrayContaining(['postgres_data', 'redis_data', 'loki_data']),
  );
});

it('container log pipeline > compose api service configures env overrides, label, restart, and healthy deps', () => {
  const api = loadCompose().services?.api;

  expect(api).toBeDefined();
  expect(api?.build).toMatchObject({ context: '.', dockerfile: 'Dockerfile' });
  expect(api?.env_file).toContain('.env');
  expect(api?.environment).toMatchObject({
    DB_HOST: 'database',
    REDIS_HOST: 'redis',
  });
  expect(api?.ports).toContain('${PORT:-3000}:3000');
  expect(api?.restart).toBe('unless-stopped');
  expect(api?.labels?.['com.example.logging']).toBe('ndjson');
  expect(api?.depends_on?.database?.condition).toBe('service_healthy');
  expect(api?.depends_on?.redis?.condition).toBe('service_healthy');
});

it('container log pipeline > compose database and redis declare health checks and persistent volumes', () => {
  const services = loadCompose().services;
  const database = services?.database;
  const redis = services?.redis;

  expect(database?.image).toBe('postgres:16-alpine');
  expect(database?.restart).toBe('unless-stopped');
  expect(JSON.stringify(database?.healthcheck?.test)).toContain('pg_isready');
  expect(database?.volumes).toContain('postgres_data:/var/lib/postgresql/data');
  expect(database?.volumes).toContain(
    './docker/initdb:/docker-entrypoint-initdb.d',
  );

  expect(redis?.image).toBe('redis:7-alpine');
  expect(redis?.restart).toBe('unless-stopped');
  expect(JSON.stringify(redis?.healthcheck?.test)).toContain('redis-cli');
  expect(JSON.stringify(redis?.healthcheck?.test)).toContain('ping');
  expect(redis?.volumes).toContain('redis_data:/data');
});

it('container log pipeline > compose services configure json-file log rotation capped at 10m x 5', () => {
  const rawCompose = readFileSync(COMPOSE_PATH, 'utf8');
  expect(rawCompose).toContain('&default-logging');

  const services = loadCompose().services ?? {};
  for (const name of ['api', 'database', 'redis', 'loki', 'alloy']) {
    expect(services[name]?.logging).toEqual({
      driver: 'json-file',
      options: {
        'max-size': '10m',
        'max-file': '5',
      },
    });
  }
});

it('container log pipeline > compose api service mounts no log-file volumes', () => {
  const api = loadCompose().services?.api;
  expect(api?.volumes ?? []).toHaveLength(0);
});

it('container log pipeline > compose observability profile pins loki and alloy with no latest tags', () => {
  const services = loadCompose().services ?? {};

  expect(services.loki?.profiles).toEqual(['observability']);
  expect(services.loki?.image).toBe('grafana/loki:3.3.2');
  expect(services.alloy?.profiles).toEqual(['observability']);
  expect(services.alloy?.image).toBe('grafana/alloy:v1.5.1');

  for (const [, service] of Object.entries(services)) {
    if (service.image) {
      expect(isPinnedImageRef(service.image)).toBe(true);
    }
  }
});

it('container log pipeline > compose loki binds localhost 3100 with readonly config, volume, and ready check', () => {
  const loki = loadCompose().services?.loki;

  expect(loki?.ports).toContain('127.0.0.1:3100:3100');
  expect(loki?.volumes).toContain(
    './docker/observability/loki-config.yml:/etc/loki/loki-config.yml:ro',
  );
  expect(loki?.volumes).toContain('loki_data:/loki');
  expect(JSON.stringify(loki?.healthcheck?.test)).toContain(
    'http://127.0.0.1:3100/ready',
  );
});

it('container log pipeline > loki config enables tsdb, structured metadata, and differentiated retention', () => {
  const loki = loadLokiConfig();
  const schema = loki.schema_config?.configs?.[0];

  expect(loki.auth_enabled).toBe(false);
  expect(schema?.store).toBe('tsdb');
  expect(schema?.object_store).toBe('filesystem');
  expect(schema?.schema).toBe('v13');
  expect(loki.limits_config?.allow_structured_metadata).toBe(true);
  expect(loki.compactor?.retention_enabled).toBe(true);
  expect(loki.compactor?.delete_request_store).toBe('filesystem');
  expect(loki.limits_config?.retention_period).toBe('336h');
});

it('container log pipeline > loki config configures differentiated audit retention stream rule', () => {
  const rules = loadLokiConfig().limits_config?.retention_stream ?? [];
  const auditRule = rules.find(
    (rule) => rule.selector === '{category="audit"}',
  );

  expect(auditRule).toBeDefined();
  expect(auditRule?.period).toBe('2160h');
});

it('container log pipeline > alloy config discovers labeled containers and compose mounts docker socket readonly', () => {
  const alloyCompose = loadCompose().services?.alloy;
  const alloyConfig = readFileSync(ALLOY_CONFIG_PATH, 'utf8');

  expect(alloyCompose?.depends_on?.loki?.condition).toBe('service_healthy');
  expect(alloyCompose?.volumes).toContain(
    '/var/run/docker.sock:/var/run/docker.sock:ro',
  );
  expect(alloyCompose?.volumes).toContain(
    './docker/observability/alloy-config.alloy:/etc/alloy/config.alloy:ro',
  );

  expect(alloyConfig).toContain('com.example.logging=ndjson');
  expect(alloyConfig).toContain(
    '__meta_docker_container_label_com_example_logging',
  );
  expect(alloyConfig).toContain('loki.source.docker');
});

it('container log pipeline > alloy config promotes only low-cardinality labels and pushes to loki', () => {
  const alloyConfig = readFileSync(ALLOY_CONFIG_PATH, 'utf8');
  const labelsBlocks = extractAlloyLabelsBlocks(alloyConfig);
  const labelKeys = labelsBlocks.flatMap(parseAlloyLabelKeys);

  expect(alloyConfig.match(/\bstage\.labels\b/g)).toHaveLength(1);
  expect(labelsBlocks).toHaveLength(1);
  expect(alloyConfig).toContain('stage.json');
  expect(alloyConfig).toContain('stage.timestamp');
  expect(alloyConfig).toContain('RFC3339Nano');
  expect(alloyConfig).toContain('http://loki:3100/loki/api/v1/push');
  expect(labelKeys.sort()).toEqual(
    ['category', 'environment', 'level', 'service'].sort(),
  );
});

it('container log pipeline > alloy stage.labels excludes request_id, correlation_id, ip, actor, and path', () => {
  const alloyConfig = readFileSync(ALLOY_CONFIG_PATH, 'utf8');
  const labelsBlocks = extractAlloyLabelsBlocks(alloyConfig);
  const labelKeys = labelsBlocks.flatMap(parseAlloyLabelKeys);

  expect(labelsBlocks.length).toBeGreaterThan(0);
  expect(labelKeys.length).toBeGreaterThan(0);

  for (const forbidden of [
    'request_id',
    'correlation_id',
    'ip',
    'actor',
    'actor.id',
    'path',
  ]) {
    expect(labelKeys).not.toContain(forbidden);
  }
});

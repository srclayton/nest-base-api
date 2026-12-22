import { readFileSync } from 'fs';
import { join } from 'path';

const ROOT_DIR = process.cwd();
const DOCKERIGNORE_PATH = join(ROOT_DIR, '.dockerignore');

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

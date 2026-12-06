import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ALLOWED_RUNTIMES = new Set([
  'nodejs',
  'cloudflare',
  'workerd',
  'vercel-edge',
  'edge-light',
  'deno',
  'bun',
]);

const requestedRuntime = (
  process.env.PRISMA_RUNTIME ||
  process.argv[2] ||
  'nodejs'
).trim();

const targetRuntime = ALLOWED_RUNTIMES.has(requestedRuntime)
  ? requestedRuntime
  : 'nodejs';

const schemaPath = path.resolve(process.cwd(), 'prisma/schema.prisma');

function setGeneratorRuntime(schemaContent, runtimeValue) {
  const generatorBlockRegex = /(generator\s+client\s*\{[\s\S]*?\n\})/;
  const match = schemaContent.match(generatorBlockRegex);

  if (!match) {
    throw new Error(
      'Blok `generator client { ... }` tidak ditemukan di prisma/schema.prisma',
    );
  }

  const block = match[1];
  const runtimeLineRegex = /^(\s*runtime\s*=\s*)"[^"]*"/m;

  const updatedBlock = runtimeLineRegex.test(block)
    ? block.replace(runtimeLineRegex, `$1"${runtimeValue}"`)
    : block.replace(/\n\}$/, `\n  runtime  = "${runtimeValue}"\n}`);

  return schemaContent.replace(generatorBlockRegex, updatedBlock);
}

const originalSchema = fs.readFileSync(schemaPath, 'utf8');
const targetSchema = setGeneratorRuntime(originalSchema, targetRuntime);
const cleanNodejsSchema = setGeneratorRuntime(originalSchema, 'nodejs');

// Bersihkan `.next/server` bila target runtime Prisma berubah agar webpack/Next.js
// tidak memakai cache manifest server lama dari target runtime sebelumnya.
const generatedClassPath = path.resolve(
  process.cwd(),
  'generated/prisma/internal/class.ts',
);
if (fs.existsSync(generatedClassPath)) {
  const prevClass = fs.readFileSync(generatedClassPath, 'utf8');
  const prevWasEdgeWasm = prevClass.includes('.wasm?module');
  const nextIsEdgeWasm =
    targetRuntime === 'cloudflare' ||
    targetRuntime === 'workerd' ||
    targetRuntime === 'vercel-edge' ||
    targetRuntime === 'edge-light';
  if (prevWasEdgeWasm !== nextIsEdgeWasm) {
    fs.rmSync(path.resolve(process.cwd(), '.next/server'), {
      recursive: true,
      force: true,
    });
  }
}

console.log(`[prisma-generate] Generating Prisma Client for runtime="${targetRuntime}"...`);

try {
  if (targetSchema !== originalSchema) {
    fs.writeFileSync(schemaPath, targetSchema, 'utf8');
  }

  execSync('npx prisma generate', {
    stdio: 'inherit',
    env: process.env,
  });
} finally {
  // Selalu kembalikan schema.prisma ke runtime = "nodejs" agar repo Git tetap bersih untuk dev lokal
  const currentDisk = fs.readFileSync(schemaPath, 'utf8');
  if (currentDisk !== cleanNodejsSchema) {
    fs.writeFileSync(schemaPath, cleanNodejsSchema, 'utf8');
  }
}

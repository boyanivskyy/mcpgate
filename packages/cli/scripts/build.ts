#!/usr/bin/env bun
import { chmod, copyFile, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const cliDir = resolve(import.meta.dir, '..');
const repoRoot = resolve(cliDir, '../..');
const distDir = join(cliDir, 'dist');
const dashboardDistSrc = join(repoRoot, 'apps/dashboard/dist');
const dashboardDistDest = join(distDir, 'dashboard');

const EXTERNAL_RUNTIME_DEPS = [
  '@jitl/quickjs-ng-wasmfile-release-sync',
  '@modelcontextprotocol/sdk',
  'ajv',
  'ajv-formats',
  'commander',
  'hono',
  'quickjs-emscripten-core',
  'zod',
];

async function build(): Promise<void> {
  // 1. Ensure dashboard static assets are built
  if (!existsSync(join(dashboardDistSrc, 'index.html'))) {
    const dashBuild = Bun.spawnSync([process.execPath, 'run', 'build:dashboard'], {
      cwd: repoRoot,
      stdout: 'inherit',
      stderr: 'inherit',
    });
    if (dashBuild.exitCode !== 0) {
      throw new Error('Dashboard build failed');
    }
  }

  await rm(distDir, { recursive: true, force: true });
  await mkdir(distDir, { recursive: true });

  // 2. Bundle CLI + inlined @toolward/core & @toolward/server into single dist/cli.js
  const result = await Bun.build({
    entrypoints: [join(cliDir, 'src/index.ts')],
    outdir: distDir,
    naming: 'cli.js',
    target: 'bun',
    format: 'esm',
    minify: false,
    external: EXTERNAL_RUNTIME_DEPS,
  });

  if (!result.success) {
    for (const log of result.logs) {
      console.error(log);
    }
    throw new Error('CLI bundle build failed');
  }

  const cliOutPath = join(distDir, 'cli.js');
  const rawJs = await readFile(cliOutPath, 'utf8');
  const withShebang = rawJs.startsWith('#!') ? rawJs : `#!/usr/bin/env bun\n${rawJs}`;
  await writeFile(cliOutPath, withShebang, 'utf8');
  await chmod(cliOutPath, 0o755);

  // 3. Embed built dashboard static assets + copy README & LICENSE for npm tarball
  await cp(dashboardDistSrc, dashboardDistDest, { recursive: true });
  await copyFile(join(repoRoot, 'README.md'), join(cliDir, 'README.md'));
  await copyFile(join(repoRoot, 'LICENSE'), join(cliDir, 'LICENSE'));

  const sizeKb = (Buffer.byteLength(withShebang, 'utf8') / 1024).toFixed(1);
  console.log(`Built packages/cli/dist/cli.js (${sizeKb} KB) + embedded dashboard assets.`);
}

await build();

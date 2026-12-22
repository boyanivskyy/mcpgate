import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Config } from '@remotion/cli/config';

function detectLocalHeadlessShell(): string | undefined {
  if (
    process.env.REMOTION_BROWSER_EXECUTABLE &&
    existsSync(process.env.REMOTION_BROWSER_EXECUTABLE)
  ) {
    return process.env.REMOTION_BROWSER_EXECUTABLE;
  }

  const playwrightDir = join(homedir(), 'Library', 'Caches', 'ms-playwright');
  if (!existsSync(playwrightDir)) {
    return undefined;
  }

  const entries = readdirSync(playwrightDir)
    .filter((name) => name.startsWith('chromium_headless_shell-'))
    .toSorted()
    .toReversed();

  for (const entry of entries) {
    const candidates = [
      join(playwrightDir, entry, 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell'),
      join(playwrightDir, entry, 'chrome-headless-shell-mac-x64', 'chrome-headless-shell'),
      join(playwrightDir, entry, 'chrome-headless-shell', 'chrome-headless-shell'),
    ];
    for (const candidate of candidates) {
      if (existsSync(candidate)) {
        return candidate;
      }
    }
  }

  return undefined;
}

const localBrowser = detectLocalHeadlessShell();
if (localBrowser) {
  Config.setBrowserExecutable(localBrowser);
}

Config.setVideoImageFormat('jpeg');
Config.setOverwriteOutput(true);

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

export type ExportHarnessTarget = 'antigravity' | 'claude' | 'codex';

export interface ExportHarnessPluginOptions {
  harness: ExportHarnessTarget;
  outputDir: string;
  mcpgateConfigPath: string;
  dbPath?: string;
  gatewayCommand?: string;
  cliEntryPath?: string;
  onViolation?: 'ask' | 'deny';
  includeHooks?: boolean;
}

export interface ExportHarnessPluginResult {
  harness: ExportHarnessTarget;
  outputDir: string;
  filesWritten: string[];
  installHint: string;
}

const TOOLWARD_SKILL_MD = `---
name: toolward
description: Progressive MCP discovery (.d.ts), QuickJS-NG WebAssembly Code Mode (run_code), SQLite @handle inspection, and runtime Lethal Trifecta governance via toolward.
---

# toolward Workflow

When using tools behind \`toolward\`:

1. **Discover lazily:** Call \`discover({ query, format: "ts", limit: 5 })\` to receive compact TypeScript \`.d.ts\` signatures instead of verbose JSON Schemas.
2. **Use \`run_code\` for multi-step workflows:** Whenever a task joins 2+ tools, paginates pages, or filters large logs/tables, write a concise TypeScript snippet in \`run_code\` calling \`await mcp.<server>.<tool>(args)\` so intermediate JSON stays inside the QuickJS-NG WebAssembly isolate and never bloats LLM context.
3. **Inspect large handles safely:** When \`call_tool\` returns an offloaded \`@handle_<id>\` preview, use \`inspect_handle({ handle, jsonPath, grep, offset, limit })\` or \`await handles.read(handle)\` inside \`run_code\`.
4. **Respect Lethal Trifecta pauses:** If a session has read untrusted external input and sensitive private data, any external sink call pauses for explicit human approval.
`;

async function writeTextFile(filePath: string, content: string): Promise<string> {
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, content, 'utf8');
  return filePath;
}

function buildCliLaunchParts(options: ExportHarnessPluginOptions): {
  command: string;
  baseArgs: string[];
  shellPrefix: string;
} {
  if (options.cliEntryPath) {
    const bin = options.gatewayCommand ?? 'bun';
    const entry = resolve(options.cliEntryPath);
    return {
      command: bin,
      baseArgs: ['run', entry],
      shellPrefix: `${bin} run ${JSON.stringify(entry)}`,
    };
  }

  const bin = options.gatewayCommand ?? 'bunx';
  const baseArgs = bin === 'toolward' ? [] : ['toolward'];
  const shellPrefix = bin === 'toolward' ? 'toolward' : `${bin} toolward`;
  return { command: bin, baseArgs, shellPrefix };
}

/**
 * Exports a native, ready-to-enable plugin bundle for Antigravity, Claude Code, or Codex CLI
 * wiring both the toolward MCP server and the PreToolUse runtime hook firewall.
 */
export async function exportHarnessPlugin(
  options: ExportHarnessPluginOptions,
): Promise<ExportHarnessPluginResult> {
  const outDir = resolve(options.outputDir);
  const configPath = resolve(options.mcpgateConfigPath);
  const dbPath = options.dbPath ? resolve(options.dbPath) : '.toolward/toolward.db';
  const onViolation = options.onViolation ?? 'ask';
  const includeHooks = options.includeHooks ?? true;
  const { command, baseArgs, shellPrefix } = buildCliLaunchParts(options);
  const filesWritten: string[] = [];

  if (options.harness === 'antigravity') {
    const pluginManifest = {
      name: 'toolward',
      description:
        'Wasm Code-Mode MCP Gateway & Runtime Lethal Trifecta Firewall for MCP servers and CLI plugins.',
      repository: 'https://github.com/boyanivskyy/toolward',
    };
    const mcpConfig = {
      mcpServers: {
        toolward: {
          command,
          args: [...baseArgs, 'start', '--config', configPath],
        },
      },
    };

    filesWritten.push(
      await writeTextFile(
        join(outDir, 'plugin.json'),
        `${JSON.stringify(pluginManifest, null, 2)}\n`,
      ),
      await writeTextFile(
        join(outDir, 'mcp_config.json'),
        `${JSON.stringify(mcpConfig, null, 2)}\n`,
      ),
      await writeTextFile(join(outDir, 'skills', 'toolward', 'SKILL.md'), TOOLWARD_SKILL_MD),
    );

    if (includeHooks) {
      const hookCmd = `${shellPrefix} hook evaluate --harness antigravity --db ${JSON.stringify(dbPath)} --on-violation ${onViolation}`;
      const hooksJson = {
        'toolward-runtime-firewall': {
          enabled: true,
          PreToolUse: [
            {
              matcher: '*',
              hooks: [
                {
                  type: 'command',
                  command: hookCmd,
                  timeout: 10,
                },
              ],
            },
          ],
        },
      };
      filesWritten.push(
        await writeTextFile(join(outDir, 'hooks.json'), `${JSON.stringify(hooksJson, null, 2)}\n`),
      );
    }

    return {
      harness: 'antigravity',
      outputDir: outDir,
      filesWritten,
      installHint: `Installed/ready for ~/.gemini/config/plugins/toolward (global) or .agents/plugins/toolward (workspace).`,
    };
  }

  if (options.harness === 'claude') {
    const pluginManifest = {
      name: 'toolward',
      version: '1.0.0',
      description:
        'Wasm Code-Mode MCP Gateway & Runtime Lethal Trifecta Firewall for Claude Code MCP servers and Bash/CLI plugins.',
    };
    const mcpConfig = {
      mcpServers: {
        toolward: {
          command,
          args: [...baseArgs, 'start', '--config', configPath],
        },
      },
    };

    filesWritten.push(
      await writeTextFile(
        join(outDir, '.claude-plugin', 'plugin.json'),
        `${JSON.stringify(pluginManifest, null, 2)}\n`,
      ),
      await writeTextFile(join(outDir, '.mcp.json'), `${JSON.stringify(mcpConfig, null, 2)}\n`),
      await writeTextFile(join(outDir, 'skills', 'toolward', 'SKILL.md'), TOOLWARD_SKILL_MD),
    );

    if (includeHooks) {
      const hookCmd = `${shellPrefix} hook evaluate --harness claude --db ${JSON.stringify(dbPath)} --on-violation ${onViolation}`;
      const hooksJson = {
        hooks: {
          PreToolUse: [
            {
              matcher: '*',
              hooks: [
                {
                  type: 'command',
                  command: hookCmd,
                  timeout: 10,
                },
              ],
            },
          ],
        },
      };
      filesWritten.push(
        await writeTextFile(
          join(outDir, 'hooks', 'hooks.json'),
          `${JSON.stringify(hooksJson, null, 2)}\n`,
        ),
      );
    }

    return {
      harness: 'claude',
      outputDir: outDir,
      filesWritten,
      installHint: `Launch Claude Code with: claude --plugin-dir ${outDir}`,
    };
  }

  // Codex CLI TOML snippet
  const startArgs = [...baseArgs, 'start', '--config', configPath];
  const argsToml = startArgs.map((arg) => JSON.stringify(arg)).join(', ');
  const codexToml = `# Paste into ~/.codex/config.toml\n[mcp_servers.toolward]\ncommand = ${JSON.stringify(command)}\nargs = [${argsToml}]\n`;
  filesWritten.push(await writeTextFile(join(outDir, 'codex-mcp-snippet.toml'), codexToml));

  return {
    harness: 'codex',
    outputDir: outDir,
    filesWritten,
    installHint: `Append ${join(outDir, 'codex-mcp-snippet.toml')} into ~/.codex/config.toml`,
  };
}

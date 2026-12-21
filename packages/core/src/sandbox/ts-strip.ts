const tsTranspiler = new Bun.Transpiler({
  loader: 'ts',
  target: 'browser',
  minifyWhitespace: false,
});

/**
 * Wraps user TypeScript/ES2022 code in an async function body and strips TypeScript types
 * using Bun's native transpiler (<1ms, zero external toolchain).
 */
export function prepareSandboxScript(userCode: string): string {
  const wrappedTs = `async function __mcpgate_main__() {\n${userCode}\n}\n`;
  const stripped = tsTranspiler.transformSync(wrappedTs);

  // Guard against Bun.Transpiler emitting trailing ESM `export {};` markers in script mode.
  const withoutExports = stripped.replace(/^\s*export\s*\{\s*\}\s*;?\s*$/gm, '');

  return `${withoutExports}\n__mcpgate_main__().then(\n  (val) => __mcpgate_done__(true, val),\n  (err) => __mcpgate_done__(false, err)\n);`;
}

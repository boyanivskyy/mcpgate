/**
 * Guest-side bootstrap code injected into each fresh QuickJS-NG isolate.
 * Exposes ONLY `mcp`, `handles`, and `console`, then removes raw host bridge hooks from `globalThis`.
 */
export const SANDBOX_BOOTSTRAP_JS = `
(() => {
  const callToolBridge = globalThis.__mcpgate_call_tool__;
  const readHandleBridge = globalThis.__mcpgate_read_handle__;
  const logBridge = globalThis.__mcpgate_log__;
  const doneBridge = globalThis.__mcpgate_done_raw__;

  delete globalThis.__mcpgate_call_tool__;
  delete globalThis.__mcpgate_read_handle__;
  delete globalThis.__mcpgate_log__;
  delete globalThis.__mcpgate_done_raw__;

  const safeStringify = (value) => {
    if (value === undefined) return 'undefined';
    try {
      return JSON.stringify(value);
    } catch {
      return JSON.stringify(String(value));
    }
  };

  const formatLogArg = (value) => {
    if (typeof value === 'string') return value;
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  };

  const parseJsonResult = (raw) => {
    if (raw === undefined || raw === 'undefined') return undefined;
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  };

  const makeServerProxy = (serverName) =>
    new Proxy(Object.create(null), {
      get(_target, toolProp) {
        if (typeof toolProp !== 'string' || toolProp === 'then') {
          return undefined;
        }
        return (args) => {
          const payload = args === undefined ? '{}' : safeStringify(args);
          return callToolBridge(serverName, toolProp, payload).then(parseJsonResult);
        };
      },
    });

  const mcpProxy = new Proxy(Object.create(null), {
    get(_target, serverProp) {
      if (typeof serverProp !== 'string' || serverProp === 'then') {
        return undefined;
      }
      return makeServerProxy(serverProp);
    },
  });

  const handlesApi = Object.freeze({
    read(handle, options) {
      const payload = options === undefined ? '{}' : safeStringify(options);
      return readHandleBridge(String(handle), payload).then(parseJsonResult);
    },
  });

  const consoleApi = Object.freeze({
    log: (...args) => logBridge('log', args.map(formatLogArg).join(' ')),
    info: (...args) => logBridge('info', args.map(formatLogArg).join(' ')),
    warn: (...args) => logBridge('warn', args.map(formatLogArg).join(' ')),
    error: (...args) => logBridge('error', args.map(formatLogArg).join(' ')),
  });

  Object.defineProperty(globalThis, 'mcp', {
    value: mcpProxy,
    writable: false,
    enumerable: true,
    configurable: false,
  });

  Object.defineProperty(globalThis, 'handles', {
    value: handlesApi,
    writable: false,
    enumerable: true,
    configurable: false,
  });

  Object.defineProperty(globalThis, 'console', {
    value: consoleApi,
    writable: false,
    enumerable: true,
    configurable: false,
  });

  Object.defineProperty(globalThis, '__mcpgate_done__', {
    value: (ok, payload) => {
      if (ok) {
        doneBridge(true, safeStringify(payload));
      } else {
        const msg =
          payload && typeof payload === 'object' && 'message' in payload
            ? String(payload.message)
            : String(payload);
        doneBridge(false, msg);
      }
    },
    writable: false,
    enumerable: false,
    configurable: false,
  });
})();
`;

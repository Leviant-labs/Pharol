import { StringDecoder } from 'node:string_decoder';
import { handleMcpMessage, type McpExecutionContext } from './mcp-server';
import { buildJsonRpcError } from './mcp-tools';

const MAX_LINE_BYTES = 1_048_576; // 1 MB
const MAX_CONCURRENT_STDIO_REQUESTS = 8;
const CONTEXT_CACHE_TTL_MS = 1_000;

export interface StdioMcpOptions {
  getContext: () => Promise<McpExecutionContext>;
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
  stderr?: NodeJS.WritableStream;
}

function isConfigMutationMessage(msg: unknown): boolean {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return false;
  const record = msg as {
    method?: unknown;
    params?: { name?: unknown; arguments?: { action?: unknown } } | null;
  };
  if (record.method !== 'tools/call') return false;
  if (!record.params || record.params.name !== 'pharol_config') return false;
  const action =
    typeof record.params.arguments?.action === 'string'
      ? record.params.arguments.action.trim().toLowerCase()
      : '';
  return action === 'set' || action === 'reset';
}

/**
 * Standalone NDJSON stdio MCP transport.
 * - Buffers partial chunks across reads, handles multi-byte UTF-8 via StringDecoder, and tolerates CRLF/LF delimiters.
 * - Executes up to 8 pipelined JSON-RPC frames concurrently while preserving response arrival order.
 * - Caches `getContext()` briefly (1s, invalidated on config mutations) so bursts don't re-read the vault repeatedly.
 * - Drains queued/in-flight requests cleanly on stdin EOF before closing.
 * - Caps individual frames at 1 MB to bound memory usage.
 * - Never writes diagnostics to stdout and never replies to notifications.
 */
export async function runStdioMcpServer(options: StdioMcpOptions): Promise<number> {
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;

  return new Promise<number>((resolve) => {
    const decoder = new StringDecoder('utf8');
    let buffer = '';
    let aborted = false;
    let finishing = false;
    let activeCount = 0;
    const pendingLines: Array<{ seq: number; line: string }> = [];
    let nextSeq = 0;
    let nextFlushSeq = 0;
    const completedFrames = new Map<number, Record<string, unknown>[]>();

    // Short-TTL context cache so bursts of pipelined MCP calls don't each re-read/decrypt the vault.
    let cachedContext: { value: McpExecutionContext; expiresAt: number } | null = null;
    let inFlightContext: Promise<McpExecutionContext> | null = null;

    const invalidateContextCache = () => {
      cachedContext = null;
      inFlightContext = null;
    };

    const loadContext = (): Promise<McpExecutionContext> => {
      const now = Date.now();
      if (cachedContext && cachedContext.expiresAt > now) {
        return Promise.resolve(cachedContext.value);
      }
      if (inFlightContext) return inFlightContext;

      let promise: Promise<McpExecutionContext>;
      promise = options
        .getContext()
        .then((value) => {
          cachedContext = { value, expiresAt: Date.now() + CONTEXT_CACHE_TTL_MS };
          return value;
        })
        .finally(() => {
          if (inFlightContext === promise) inFlightContext = null;
        });
      inFlightContext = promise;
      return promise;
    };

    const flushCompletedFrames = () => {
      while (completedFrames.has(nextFlushSeq)) {
        const frames = completedFrames.get(nextFlushSeq)!;
        completedFrames.delete(nextFlushSeq);
        nextFlushSeq++;
        for (const frame of frames) {
          if (aborted) return;
          output.write(`${JSON.stringify(frame)}\n`);
        }
      }
    };

    const enqueueFrame = (frame: Record<string, unknown>) => {
      const seq = nextSeq++;
      completedFrames.set(seq, [frame]);
      flushCompletedFrames();
    };

    const processLine = async (rawLine: string): Promise<Record<string, unknown>[]> => {
      if (aborted) return [];
      const line = rawLine.trim();
      if (!line) return [];

      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        return [buildJsonRpcError(null, -32700, 'Parse error: invalid JSON')];
      }

      const configMutation = isConfigMutationMessage(parsed);
      if (configMutation) invalidateContextCache();

      try {
        const ctx = await loadContext();
        const response = await handleMcpMessage(parsed, ctx);
        return response !== null ? [response] : [];
      } catch (err) {
        const detail = err instanceof Error ? err.message : 'internal error';
        stderr.write(`pharol mcp: ${detail}\n`);
        const reqId =
          parsed && typeof parsed === 'object' && 'id' in parsed
            ? ((parsed as { id?: string | number | null }).id ?? null)
            : null;
        if (reqId !== null || (parsed && typeof parsed === 'object' && 'id' in parsed)) {
          return [buildJsonRpcError(reqId, -32000, 'Internal MCP server error')];
        }
        return [];
      } finally {
        if (configMutation) invalidateContextCache();
      }
    };

    const cleanupListeners = () => {
      input.off('data', onData);
      input.off('end', onEnd);
      input.off('error', onAbort);
      process.off('SIGINT', onAbort);
      process.off('SIGTERM', onAbort);
    };

    const maybeFinish = () => {
      if (!finishing || aborted) return;
      if (pendingLines.length > 0 || activeCount > 0) return;
      aborted = true;
      cleanupListeners();
      resolve(0);
    };

    const drainQueue = () => {
      while (!aborted && activeCount < MAX_CONCURRENT_STDIO_REQUESTS && pendingLines.length > 0) {
        const item = pendingLines.shift()!;
        activeCount++;
        void processLine(item.line)
          .catch(() => [] as Record<string, unknown>[])
          .then((frames) => {
            completedFrames.set(item.seq, frames);
          })
          .finally(() => {
            flushCompletedFrames();
            activeCount--;
            drainQueue();
            maybeFinish();
          });
      }
    };

    const enqueueLine = (line: string) => {
      if (aborted) return;
      pendingLines.push({ seq: nextSeq++, line });
      drainQueue();
    };

    const onAbort = () => {
      if (aborted) return;
      aborted = true;
      finishing = true;
      cleanupListeners();
      resolve(0);
    };

    const onData = (chunk: Buffer | string) => {
      if (aborted || finishing) return;
      buffer += typeof chunk === 'string' ? chunk : decoder.write(chunk);
      if (Buffer.byteLength(buffer, 'utf8') > MAX_LINE_BYTES && !buffer.includes('\n')) {
        buffer = '';
        enqueueFrame(buildJsonRpcError(null, -32600, 'Invalid Request: frame exceeds 1 MB limit'));
        return;
      }

      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (Buffer.byteLength(line, 'utf8') > MAX_LINE_BYTES) {
          enqueueFrame(buildJsonRpcError(null, -32600, 'Invalid Request: frame exceeds 1 MB limit'));
          continue;
        }
        enqueueLine(line);
      }
    };

    const onEnd = () => {
      if (aborted || finishing) return;
      finishing = true;
      buffer += decoder.end();
      if (buffer.trim()) {
        const remaining = buffer;
        buffer = '';
        enqueueLine(remaining);
      }
      drainQueue();
      maybeFinish();
    };

    input.on('data', onData);
    input.on('end', onEnd);
    input.on('error', onAbort);
    process.on('SIGINT', onAbort);
    process.on('SIGTERM', onAbort);

    if ('resume' in input && typeof input.resume === 'function') {
      input.resume();
    }
  });
}

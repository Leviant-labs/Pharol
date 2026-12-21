import { handleMcpMessage, type McpExecutionContext } from './mcp-server';
import { buildJsonRpcError } from './mcp-tools';

const MAX_LINE_BYTES = 1_048_576; // 1 MB

export interface StdioMcpOptions {
  getContext: () => Promise<McpExecutionContext>;
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
  stderr?: NodeJS.WritableStream;
}

/**
 * Standalone NDJSON stdio MCP transport.
 * - Buffers partial chunks across reads and tolerates CRLF/LF delimiters.
 * - Caps individual frames at 1 MB to bound memory usage.
 * - Never writes diagnostics to stdout and never replies to notifications.
 */
export async function runStdioMcpServer(options: StdioMcpOptions): Promise<number> {
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;

  return new Promise<number>((resolve) => {
    let buffer = '';
    let closed = false;
    let queue = Promise.resolve();

    const writeFrame = (frame: Record<string, unknown>) => {
      if (closed) return;
      output.write(`${JSON.stringify(frame)}\n`);
    };

    const processLine = async (rawLine: string) => {
      const line = rawLine.trim();
      if (!line) return;

      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        writeFrame(buildJsonRpcError(null, -32700, 'Parse error: invalid JSON'));
        return;
      }

      try {
        const ctx = await options.getContext();
        const response = await handleMcpMessage(parsed, ctx);
        if (response !== null) {
          writeFrame(response);
        }
      } catch (err) {
        const detail = err instanceof Error ? err.message : 'internal error';
        stderr.write(`pharol mcp: ${detail}\n`);
        const reqId =
          parsed && typeof parsed === 'object' && 'id' in parsed
            ? ((parsed as { id?: string | number | null }).id ?? null)
            : null;
        if (reqId !== null || (parsed && typeof parsed === 'object' && 'id' in parsed)) {
          writeFrame(buildJsonRpcError(reqId, -32000, 'Internal MCP server error'));
        }
      }
    };

    const finish = () => {
      if (closed) return;
      closed = true;
      cleanupListeners();
      void queue.finally(() => resolve(0));
    };

    const onData = (chunk: Buffer | string) => {
      buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      if (Buffer.byteLength(buffer, 'utf8') > MAX_LINE_BYTES && !buffer.includes('\n')) {
        buffer = '';
        writeFrame(buildJsonRpcError(null, -32600, 'Invalid Request: frame exceeds 1 MB limit'));
        return;
      }

      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (Buffer.byteLength(line, 'utf8') > MAX_LINE_BYTES) {
          writeFrame(buildJsonRpcError(null, -32600, 'Invalid Request: frame exceeds 1 MB limit'));
          continue;
        }
        queue = queue.then(() => processLine(line));
      }
    };

    const onEnd = () => {
      if (buffer.trim()) {
        const remaining = buffer;
        buffer = '';
        queue = queue.then(() => processLine(remaining));
      }
      finish();
    };

    const onSignal = () => finish();

    const cleanupListeners = () => {
      input.off('data', onData);
      input.off('end', onEnd);
      input.off('error', onSignal);
      process.off('SIGINT', onSignal);
      process.off('SIGTERM', onSignal);
    };

    input.on('data', onData);
    input.on('end', onEnd);
    input.on('error', onSignal);
    process.on('SIGINT', onSignal);
    process.on('SIGTERM', onSignal);

    if ('resume' in input && typeof input.resume === 'function') {
      input.resume();
    }
  });
}

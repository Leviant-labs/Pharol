import { StringDecoder } from 'node:string_decoder';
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
 * - Buffers partial chunks across reads, handles multi-byte UTF-8 via StringDecoder, and tolerates CRLF/LF delimiters.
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
    let queue = Promise.resolve();

    const writeFrame = (frame: Record<string, unknown>) => {
      if (aborted) return;
      output.write(`${JSON.stringify(frame)}\n`);
    };

    const processLine = async (rawLine: string) => {
      if (aborted) return;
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

    const cleanupListeners = () => {
      input.off('data', onData);
      input.off('end', onEnd);
      input.off('error', onAbort);
      process.off('SIGINT', onAbort);
      process.off('SIGTERM', onAbort);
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
      if (aborted || finishing) return;
      finishing = true;
      buffer += decoder.end();
      if (buffer.trim()) {
        const remaining = buffer;
        buffer = '';
        queue = queue.then(() => processLine(remaining));
      }
      void queue.finally(() => {
        if (aborted) return;
        aborted = true;
        cleanupListeners();
        resolve(0);
      });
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

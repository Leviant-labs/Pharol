export interface McpJsonRpcEnvelope {
  text: string | null;
  isError: boolean;
  rpcError?: {
    code?: number;
    message?: string;
  };
  raw?: unknown;
}

/**
 * Wraps `fetch` with a bounded timeout signal composed with an optional caller `AbortSignal`.
 */
export async function fetchWithDeadline(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  parentSignal?: AbortSignal
): Promise<Response> {
  const timeoutSignal = AbortSignal.timeout(Math.max(1, Math.floor(timeoutMs)));
  const combinedSignal = parentSignal
    ? AbortSignal.any([parentSignal, timeoutSignal])
    : timeoutSignal;

  return fetch(url, {
    ...init,
    signal: combinedSignal,
  });
}

function extractEnvelopeFromObject(obj: unknown): McpJsonRpcEnvelope {
  if (!obj || typeof obj !== 'object') {
    return { text: null, isError: false, raw: obj };
  }

  const record = obj as {
    error?: { code?: number; message?: string } | string;
    result?: {
      isError?: boolean;
      content?: Array<{ text?: unknown } | null>;
    };
  };

  if (record.error) {
    const rpcError =
      typeof record.error === 'object'
        ? {
            ...(typeof record.error.code === 'number' ? { code: record.error.code } : {}),
            ...(typeof record.error.message === 'string' ? { message: record.error.message } : {}),
          }
        : { message: String(record.error) };

    return {
      text: null,
      isError: true,
      rpcError,
      raw: obj,
    };
  }

  const content = record.result?.content;
  let text: string | null = null;
  if (Array.isArray(content)) {
    const textItem = content.find(
      (item): item is { text: string } => Boolean(item && typeof item.text === 'string')
    );
    if (textItem) {
      text = textItem.text;
    }
  }

  return {
    text,
    isError: record.result?.isError === true,
    raw: obj,
  };
}

/**
 * Parses either plain JSON-RPC HTTP responses or SSE-framed `data: {...}` MCP responses,
 * surfacing `isError` and `rpcError` explicitly instead of silently returning `null`.
 */
export function parseMcpJsonRpcEnvelope(rawBody: string): McpJsonRpcEnvelope {
  if (!rawBody) {
    return { text: null, isError: false };
  }

  const trimmed = rawBody.trim();
  if (!trimmed) {
    return { text: null, isError: false };
  }

  if (trimmed.startsWith('{')) {
    try {
      return extractEnvelopeFromObject(JSON.parse(trimmed));
    } catch {
      return { text: null, isError: false };
    }
  }

  const lines = trimmed.split(/\r?\n/);
  let lastEnvelope: McpJsonRpcEnvelope | null = null;
  for (const line of lines) {
    if (!line.startsWith('data:')) continue;
    const jsonPart = line.slice(5).trim();
    if (!jsonPart || jsonPart === '[DONE]') continue;
    try {
      const envelope = extractEnvelopeFromObject(JSON.parse(jsonPart));
      if (envelope.text !== null || envelope.isError || envelope.rpcError) {
        return envelope;
      }
      lastEnvelope = envelope;
    } catch {
      // Ignore non-JSON SSE keepalive/event chunks
    }
  }

  return lastEnvelope ?? { text: null, isError: false };
}

export interface McpToolCallResult {
  status: number;
  headers: Headers;
  rawBody: string;
  envelope: McpJsonRpcEnvelope;
}

/**
 * Executes an MCP `tools/call` JSON-RPC request under a bounded deadline.
 */
export async function callMcpTool(
  endpoint: string,
  headers: Record<string, string>,
  toolName: string,
  args: Record<string, unknown>,
  timeoutMs: number,
  parentSignal?: AbortSignal,
  requestId: string | number = 1
): Promise<McpToolCallResult> {
  const response = await fetchWithDeadline(
    endpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...headers,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: requestId,
        method: 'tools/call',
        params: {
          name: toolName,
          arguments: args,
        },
      }),
    },
    timeoutMs,
    parentSignal
  );

  const rawBody = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    rawBody,
    envelope: parseMcpJsonRpcEnvelope(rawBody),
  };
}

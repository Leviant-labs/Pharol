import { after } from 'node:test';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { NextRequest } from 'next/server';
import { POST as mcpPOST } from '../app/api/mcp/route';
import { handleMcpMessage } from './mcp-server';
import { runStdioMcpServer } from './mcp-stdio';
import {
  buildJsonRpcError,
  buildJsonRpcSuccess,
  LEGACY_MCP_TOOL_MIGRATION,
  SEARX_MCP_SERVER_INFO,
  SEARX_MCP_TOOLS,
} from './mcp-tools';
import { renderReaderMarkdown } from './reader-service';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pharol-mcp-test-'));
const prevDataDir = process.env.PHAROL_DATA_DIR;
const prevConfigPath = process.env.PHAROL_CONFIG_PATH;
process.env.PHAROL_DATA_DIR = tmpDir;
process.env.PHAROL_CONFIG_PATH = path.join(tmpDir, 'config.json');

after(() => {
  if (prevDataDir === undefined) delete process.env.PHAROL_DATA_DIR;
  else process.env.PHAROL_DATA_DIR = prevDataDir;
  if (prevConfigPath === undefined) delete process.env.PHAROL_CONFIG_PATH;
  else process.env.PHAROL_CONFIG_PATH = prevConfigPath;
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('SEARX_MCP_SERVER_INFO defines v2.0.0 MCP server metadata', () => {
  assert.equal(SEARX_MCP_SERVER_INFO.name, 'pharol-mcp');
  assert.equal(SEARX_MCP_SERVER_INFO.version, '2.0.0');
});

test('SEARX_MCP_TOOLS exposes exactly 4 compact CLI-mirroring tools', () => {
  const names = SEARX_MCP_TOOLS.map((t) => t.name);
  assert.deepEqual(names, ['pharol_search', 'pharol_read', 'pharol_paper', 'pharol_config']);

  for (const tool of SEARX_MCP_TOOLS) {
    assert.equal(tool.inputSchema.type, 'object');
    assert.equal(typeof tool.inputSchema.properties, 'object');
    assert.equal(tool.annotations?.destructiveHint, false);
  }

  const search = SEARX_MCP_TOOLS.find((t) => t.name === 'pharol_search')!;
  assert.equal(search.annotations?.readOnlyHint, true);
  for (const prop of ['query', 'mode', 'category', 'region', 'timeRange', 'engines', 'page', 'limit', 'fusion', 'strategy', 'tier1', 'noAi', 'profile', 'topic', 'access']) {
    assert.ok(search.inputSchema.properties[prop], `pharol_search must expose ${prop}`);
  }

  const config = SEARX_MCP_TOOLS.find((t) => t.name === 'pharol_config')!;
  assert.equal(config.annotations?.readOnlyHint, false);
});

test('POST /api/mcp returns -32602 for invalid policy overrides and -32601 migration hints for legacy tools', async () => {
  const sendRpc = (toolName: string, args: Record<string, unknown>) =>
    mcpPOST(
      new NextRequest('http://127.0.0.1:3000/api/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 'err-1',
          method: 'tools/call',
          params: { name: toolName, arguments: args },
        }),
      })
    );

  const badFusion = await sendRpc('pharol_search', { query: 'rust', fusion: 'magic' });
  assert.equal(badFusion.status, 400);
  assert.equal((await badFusion.json()).error.code, -32602);

  const badStrategy = await sendRpc('pharol_search', { query: 'chips', category: 'news', strategy: 'unlimited' });
  assert.equal(badStrategy.status, 400);
  assert.equal((await badStrategy.json()).error.code, -32602);

  const badNoAi = await sendRpc('pharol_search', { query: 'llm', category: 'science', noAi: 'yes' });
  assert.equal(badNoAi.status, 400);
  assert.equal((await badNoAi.json()).error.code, -32602);

  for (const legacy of Object.keys(LEGACY_MCP_TOOL_MIGRATION)) {
    const res = await sendRpc(legacy, {});
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error.code, -32601);
    assert.match(body.error.message, /pharol_/);
  }
});

test('pharol_config blocks mutations when allowMutations is false and rejects SSRF in pharol_read', async () => {
  const forbidden = await handleMcpMessage(
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'pharol_config', arguments: { action: 'set', path: 'fusion.method', value: 'consensus' } },
    },
    { providerContext: {}, allowMutations: false }
  );
  assert.equal((forbidden as any)?.error?.code, -32003);

  const ssrf = await handleMcpMessage(
    {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'pharol_read', arguments: { url: 'http://127.0.0.1:8080/internal' } },
    },
    { providerContext: {}, allowMutations: false }
  );
  assert.equal((ssrf as any)?.error?.code, -32602);
  assert.match((ssrf as any)?.error?.message, /public HTTP\(S\)/);
});

test('handleMcpMessage negotiates protocolVersion and suppresses notification responses', async () => {
  const notif = await handleMcpMessage(
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { providerContext: {}, allowMutations: true }
  );
  assert.equal(notif, null);

  const init = await handleMcpMessage(
    { jsonrpc: '2.0', id: 'init-1', method: 'initialize', params: { protocolVersion: '2024-11-05' } },
    { providerContext: {}, allowMutations: true }
  );
  assert.equal((init as any)?.result?.protocolVersion, '2024-11-05');
});

test('runStdioMcpServer speaks NDJSON, emits zero bytes for notifications, and exits cleanly on EOF', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const stderr = new PassThrough();
  let stdoutText = '';
  output.on('data', (chunk) => {
    stdoutText += chunk.toString('utf8');
  });

  const serverPromise = runStdioMcpServer({
    input,
    output,
    stderr,
    getContext: async () => ({ providerContext: {}, allowMutations: true }),
  });

  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } })}\n`);
  input.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\r\n`);
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`);
  input.write('not-valid-json\n');
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'ping' })}`);
  input.end();

  const code = await serverPromise;
  assert.equal(code, 0);

  const frames = stdoutText
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.equal(frames.length, 4);
  assert.equal(frames[0].id, 1);
  assert.equal(frames[1].id, 2);
  assert.deepEqual(
    frames[1].result.tools.map((t: { name: string }) => t.name),
    ['pharol_search', 'pharol_read', 'pharol_paper', 'pharol_config']
  );
  assert.equal(frames[2].error.code, -32700);
  assert.equal(frames[3].id, 3);
  assert.deepEqual(frames[3].result, {});
});

test('runStdioMcpServer pipelines concurrent requests, preserves response order, and coalesces getContext', async (t) => {
  t.mock.method(globalThis, 'fetch', async (input: string | URL) => {
    const u = String(input);
    if (u.includes('slow-1.example.org') || u.includes('slow-2.example.org')) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      const host = new URL(u).hostname;
      const body = `Substantive paragraph content for pipelined concurrency verification on ${host}. `.repeat(6);
      return new Response(
        `<html><head><title>Slow ${host}</title></head><body><article><p>First ${body}</p><p>Second ${body}</p></article></body></html>`,
        { status: 200, headers: { 'Content-Type': 'text/html' } }
      );
    }
    return new Response('Not found', { status: 404 });
  });

  const input = new PassThrough();
  const output = new PassThrough();
  const stderr = new PassThrough();
  let stdoutText = '';
  output.on('data', (chunk) => {
    stdoutText += chunk.toString('utf8');
  });

  let contextCalls = 0;
  const startedAt = Date.now();
  const serverPromise = runStdioMcpServer({
    input,
    output,
    stderr,
    getContext: async () => {
      contextCalls++;
      return { providerContext: {}, allowMutations: true };
    },
  });

  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'pharol_read', arguments: { url: 'https://slow-1.example.org/a' } } })}\n`);
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'pharol_read', arguments: { url: 'https://slow-2.example.org/b' } } })}\n`);
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list' })}\n`);
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'pharol_config', arguments: { action: 'show' } } })}\n`);
  input.end();

  const code = await serverPromise;
  const elapsed = Date.now() - startedAt;

  assert.equal(code, 0, 'all pipelined responses must be drained before EOF exit');
  assert.equal(contextCalls, 1, 'pipelined burst should coalesce getContext()');
  assert.ok(elapsed < 250, `pipelined requests should execute concurrently, took ${elapsed}ms`);

  const frames = stdoutText
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.equal(frames.length, 4);
  assert.deepEqual(frames.map((f) => f.id), [1, 2, 3, 4]);
  assert.ok(frames[0].result.content[0].text.includes('slow-1.example.org'));
  assert.ok(frames[1].result.content[0].text.includes('slow-2.example.org'));
  assert.equal(frames[2].result.tools.length, 4);
  assert.ok(frames[3].result.content[0].text.includes('profile'));
});

test('POST /api/mcp blocks pharol_config mutations when PHAROL_ORIGIN is set', async () => {
  const prevOrigin = process.env.PHAROL_ORIGIN;
  process.env.PHAROL_ORIGIN = 'https://pharol.example';
  try {
    const res = await mcpPOST(
      new NextRequest('https://pharol.example/api/mcp', {
        method: 'POST',
        headers: {
          Host: 'pharol.example',
          Origin: 'https://pharol.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 'mut-1',
          method: 'tools/call',
          params: { name: 'pharol_config', arguments: { action: 'set', path: 'fusion.method', value: 'consensus' } },
        }),
      })
    );
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, -32003);
  } finally {
    if (prevOrigin === undefined) delete process.env.PHAROL_ORIGIN;
    else process.env.PHAROL_ORIGIN = prevOrigin;
  }
});

test('pharol_read supports parallel urls[] batching, maxChars pagination, and YAML frontmatter', async (t) => {
  const longText = 'Substantive paragraph content for verification. '.repeat(25);
  t.mock.method(globalThis, 'fetch', async (input: string | URL) => {
    const u = String(input);
    return new Response(
      `<html><head><title>Story from ${new URL(u).hostname}</title></head><body><article><p>First section: ${longText}</p><p>Second section: ${longText}</p></article></body></html>`,
      { status: 200, headers: { 'Content-Type': 'text/html' } }
    );
  });

  const batch = await handleMcpMessage(
    {
      jsonrpc: '2.0',
      id: 'batch-1',
      method: 'tools/call',
      params: {
        name: 'pharol_read',
        arguments: {
          urls: ['https://one.example.org/a', 'http://127.0.0.1:8080/blocked'],
          format: 'markdown',
          maxChars: 500,
          offset: 0,
        },
      },
    },
    { providerContext: {}, allowMutations: false }
  );

  const payload = JSON.parse((batch as any).result.content[0].text);
  assert.equal(payload.count, 2);
  assert.equal(payload.items[0].ok, true);
  assert.equal(payload.items[0].extractor, 'direct');
  assert.equal(payload.items[0].truncated, true);
  assert.equal(payload.items[0].nextOffset, 500);
  assert.match(payload.items[0].text, /^---\nurl: https:\/\/one\.example\.org\/a\n/);
  assert.equal(payload.items[1].ok, false);
  assert.match(payload.items[1].error, /public HTTP\(S\)/);
});

test('pharol_search echoes parsedQuery and OR warning without synthetic fallbacks', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('Unavailable', { status: 503 }));
  const res = await handleMcpMessage(
    {
      jsonrpc: '2.0',
      id: 'pq-1',
      method: 'tools/call',
      params: {
        name: 'pharol_search',
        arguments: {
          query: 'alpha OR beta from:today in:portugal',
          engines: ['marginalia'],
          noAi: true,
        },
      },
    },
    { providerContext: {}, allowMutations: false }
  );

  const payload = JSON.parse((res as any).result.content[0].text);
  assert.equal(payload.parsedQuery.timeRange, 'day');
  assert.equal(payload.parsedQuery.region, 'pt-PT');
  assert.ok(Array.isArray(payload.warnings) && payload.warnings.some((w: string) => /OR/i.test(w)));
  assert.deepEqual(payload.results, []);
});

test('renderReaderMarkdown formats headings, quotes, code blocks, and lists cleanly', () => {
  const md = renderReaderMarkdown({
    url: 'https://example.org/post',
    title: 'Sample Article',
    siteName: 'Example',
    paragraphs: ['Fallback paragraph'],
    readingTimeMinutes: 2,
    type: 'article',
    blocks: [
      { type: 'h2', text: 'Overview' },
      { type: 'p', text: 'First paragraph.' },
      { type: 'quote', text: 'Quoted line.' },
      { type: 'code', text: 'const x = 1;' },
      { type: 'ul', text: '', items: ['Alpha', 'Beta'] },
    ],
  });
  assert.match(md, /^# Sample Article/);
  assert.match(md, /## Overview/);
  assert.match(md, /> Quoted line\./);
  assert.match(md, /```\nconst x = 1;\n```/);
  assert.match(md, /- Alpha\n- Beta/);
});

test('buildJsonRpcSuccess and buildJsonRpcError construct compliant JSON-RPC 2.0 envelopes', () => {
  const ok = buildJsonRpcSuccess(42, { tools: [] });
  assert.deepEqual(ok, {
    jsonrpc: '2.0',
    id: 42,
    result: { tools: [] },
  });

  const err = buildJsonRpcError('req-1', -32602, 'Invalid params');
  assert.deepEqual(err, {
    jsonrpc: '2.0',
    id: 'req-1',
    error: { code: -32602, message: 'Invalid params' },
  });
});

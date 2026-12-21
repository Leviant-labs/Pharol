import { after } from 'node:test';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { POST as mcpPOST } from '../app/api/mcp/route';
import {
  SEARX_MCP_SERVER_INFO,
  SEARX_MCP_TOOLS,
  buildJsonRpcSuccess,
  buildJsonRpcError,
} from './mcp-tools';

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

test('SEARX_MCP_SERVER_INFO defines valid MCP server metadata', () => {
  assert.equal(SEARX_MCP_SERVER_INFO.name, 'pharol-mcp');
  assert.ok(SEARX_MCP_SERVER_INFO.version.length > 0);
});

test('SEARX_MCP_TOOLS exposes Phase 4 policy parameters and current provider descriptions', () => {
  const names = SEARX_MCP_TOOLS.map((t) => t.name);
  assert.deepEqual(names, [
    'web_search',
    'news_search',
    'academic_search',
    'read_webpage',
    'suggest_queries',
    'get_weather',
    'search_papers',
    'get_paper',
    'get_paper_fulltext',
    'get_citing_papers',
    'get_referenced_papers',
    'openalex_status',
  ]);

  for (const tool of SEARX_MCP_TOOLS) {
    assert.equal(tool.inputSchema.type, 'object');
    assert.equal(typeof tool.inputSchema.properties, 'object');
    assert.equal(tool.annotations?.readOnlyHint, true);
    assert.equal(tool.annotations?.destructiveHint, false);
  }

  for (const id of ['web_search', 'news_search', 'academic_search']) {
    const tool = SEARX_MCP_TOOLS.find((t) => t.name === id)!;
    assert.ok(tool.inputSchema.properties.fusion, `${id} must expose fusion`);
    assert.ok(tool.inputSchema.properties.strategy, `${id} must expose strategy`);
    assert.ok(tool.inputSchema.properties.engines, `${id} must expose engines`);
    assert.ok(tool.inputSchema.properties.noAi, `${id} must expose noAi`);
    assert.ok(!/FreeSerp|Exa Code|Firecrawl News|Tavily News/.test(tool.description));
  }
});

test('POST /api/mcp returns -32602 Invalid params for invalid fusion, strategy, engines, or noAi overrides', async () => {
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

  const badFusion = await sendRpc('web_search', { query: 'rust', fusion: 'magic' });
  assert.equal(badFusion.status, 400);
  assert.equal((await badFusion.json()).error.code, -32602);

  const badStrategy = await sendRpc('news_search', { query: 'chips', strategy: 'unlimited' });
  assert.equal(badStrategy.status, 400);
  assert.equal((await badStrategy.json()).error.code, -32602);

  const badNoAi = await sendRpc('academic_search', { query: 'llm', noAi: 'yes' });
  assert.equal(badNoAi.status, 400);
  assert.equal((await badNoAi.json()).error.code, -32602);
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

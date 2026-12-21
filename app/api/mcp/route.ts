import { NextRequest, NextResponse } from 'next/server';
import { handleMcpMessage } from '@/lib/mcp-server';
import {
  buildJsonRpcError,
  SEARX_MCP_SERVER_INFO,
  SEARX_MCP_TOOLS,
} from '@/lib/mcp-tools';
import {
  hasProxyForwardingHeaders,
  isLocalVaultEnabledForHttp,
  requestProviderContext,
  sameOrigin,
} from '@/lib/provider-credentials';
import { getCapabilitiesEnvMap } from '@/lib/providers/manifest';
import { getVaultCredentialStatus } from '@/lib/search/credentials-store';
import { collectActiveSecretValues } from '@/lib/search/redact';

const CORS_HEADERS = {
  'Cache-Control': 'private, no-store',
  Vary: 'Cookie, Origin',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Session-Id, MCP-Protocol-Version',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(req: NextRequest) {
  const proto = req.headers.get('x-forwarded-proto') || req.nextUrl.protocol.replace(':', '') || 'http';
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || 'localhost:3000';
  const origin = `${proto}://${host}`;

  return NextResponse.json(
    {
      name: SEARX_MCP_SERVER_INFO.name,
      version: SEARX_MCP_SERVER_INFO.version,
      protocol: 'MCP JSON-RPC 2.0 over HTTP POST (stdio recommended via `pharol mcp`)',
      endpoint: `${origin}/api/mcp`,
      tools: SEARX_MCP_TOOLS.map((t) => ({
        name: t.name,
        title: t.title,
        description: t.description,
      })),
    },
    { headers: CORS_HEADERS }
  );
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      buildJsonRpcError(null, -32700, 'Parse error: invalid JSON'),
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const providerContext = requestProviderContext(req);
  const localVault = isLocalVaultEnabledForHttp(req);
  const allowMutations =
    !process.env.PHAROL_ORIGIN &&
    sameOrigin(req, true, { requireLoopbackFallback: true }) &&
    !hasProxyForwardingHeaders(req);

  const response = await handleMcpMessage(body, {
    providerContext,
    allowMutations,
    acceptLanguage: req.headers.get('accept-language') || undefined,
    secretValues: [
      ...collectActiveSecretValues(process.env, providerContext.userConfig),
      ...collectActiveSecretValues(process.env, providerContext.providerDefaults),
    ],
    getKeyStatus: async () => {
      if (localVault) {
        return getVaultCredentialStatus(process.env);
      }
      const envKeysActive: Record<string, boolean> = {};
      for (const [key, envName] of Object.entries(getCapabilitiesEnvMap())) {
        envKeysActive[key] = Boolean(process.env[envName]?.trim());
      }
      envKeysActive.gemini = Boolean(process.env.GEMINI_API_KEY?.trim());
      return {
        envKeysActive,
        note: 'Vault status is restricted to local loopback mode. Raw keys are never returned.',
      };
    },
  });

  if (response === null) {
    return new NextResponse(null, { status: 202, headers: CORS_HEADERS });
  }

  const errorObj = (response as { error?: { code?: number } }).error;
  let status = 200;
  if (errorObj?.code === -32700 || errorObj?.code === -32600 || errorObj?.code === -32602) {
    status = 400;
  } else if (errorObj?.code === -32003) {
    status = 403;
  } else if (errorObj?.code === -32601) {
    status = 404;
  } else if (errorObj?.code === -32000) {
    status = 500;
  }

  return NextResponse.json(response, { status, headers: CORS_HEADERS });
}

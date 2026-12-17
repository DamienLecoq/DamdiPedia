/**
 * The Model Context Protocol (spec 9), as Claude speaks it to the connector: JSON-RPC 2.0 over the
 * Streamable HTTP transport, without sessions nor server-sent events. Each POST carries one message
 * (or, before 2025-06-18, a batch); a request is answered in JSON, a notification with 202.
 */

/** The versions this server speaks, the latest first. */
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const;

export const SERVER_INFO = { name: 'damdipedia', title: 'DamdiPedia', version: '1.0.0' };

export interface McpTool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  };
}

/** What a tool gives back: a text for Claude, and the same data as JSON. */
export interface ToolResult {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export interface McpServer {
  instructions: string;
  tools: McpTool[];
  call(name: string, args: Record<string, unknown>): Promise<ToolResult>;
}

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

type JsonRpcResponse =
  | { jsonrpc: '2.0'; id: string | number | null; result: unknown }
  | {
      jsonrpc: '2.0';
      id: string | number | null;
      error: { code: number; message: string; data?: unknown };
    };

export const RPC_ERRORS = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
} as const;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRequest(value: unknown): value is JsonRpcRequest {
  return (
    isObject(value) &&
    value.jsonrpc === '2.0' &&
    typeof value.method === 'string' &&
    (value.params === undefined || isObject(value.params)) &&
    (value.id === undefined ||
      value.id === null ||
      typeof value.id === 'string' ||
      typeof value.id === 'number')
  );
}

function failure(id: string | number | null, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

/** The version both speak: the client's when this server knows it, else the latest. */
export function negotiate(requested: unknown): string {
  return typeof requested === 'string' &&
    (PROTOCOL_VERSIONS as readonly string[]).includes(requested)
    ? requested
    : PROTOCOL_VERSIONS[0];
}

/** Answers one message; null for a notification or a response, which get no answer. */
export async function answer(message: unknown, server: McpServer): Promise<JsonRpcResponse | null> {
  if (!isRequest(message)) {
    // A response to a request of ours (we make none), or nothing valid.
    if (isObject(message) && message.jsonrpc === '2.0' && !('method' in message)) return null;
    const id =
      isObject(message) && (typeof message.id === 'string' || typeof message.id === 'number')
        ? message.id
        : null;
    return failure(id, RPC_ERRORS.invalidRequest, 'Invalid request');
  }
  if (message.id === undefined) return null;
  const { id } = message;
  const params = message.params ?? {};

  switch (message.method) {
    case 'initialize':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: negotiate(params.protocolVersion),
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions: server.instructions,
        },
      };
    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };
    case 'tools/list':
      return { jsonrpc: '2.0', id, result: { tools: server.tools } };
    case 'tools/call': {
      const name = params.name;
      const args = params.arguments ?? {};
      if (typeof name !== 'string' || !isObject(args)) {
        return failure(id, RPC_ERRORS.invalidParams, 'Invalid params');
      }
      if (!server.tools.some((tool) => tool.name === name)) {
        return failure(id, RPC_ERRORS.invalidParams, `Unknown tool: ${name}`);
      }
      try {
        return { jsonrpc: '2.0', id, result: await server.call(name, args) };
      } catch (error) {
        console.error('MCP tool failed', name, error instanceof Error ? error.message : error);
        return failure(id, RPC_ERRORS.internal, 'Internal error');
      }
    }
    default:
      return failure(id, RPC_ERRORS.methodNotFound, `Method not found: ${message.method}`);
  }
}

/** Answers the body of a POST: one message or a batch. */
export async function answerBody(
  body: unknown,
  server: McpServer,
): Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
  if (Array.isArray(body)) {
    if (body.length === 0) return failure(null, RPC_ERRORS.invalidRequest, 'Empty batch');
    const answers: JsonRpcResponse[] = [];
    for (const message of body) {
      const one = await answer(message, server);
      if (one) answers.push(one);
    }
    return answers.length > 0 ? answers : null;
  }
  return answer(body, server);
}

export function parseFailure(): JsonRpcResponse {
  return failure(null, RPC_ERRORS.parse, 'Parse error');
}

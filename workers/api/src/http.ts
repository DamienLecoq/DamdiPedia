import type { ApiErrorBody, ApiErrorCode } from '@damdipedia/shared';

export function json(status: number, body: unknown, headers?: HeadersInit): Response {
  const response = new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
  if (headers) {
    new Headers(headers).forEach((value, key) => response.headers.set(key, value));
  }
  return response;
}

/**
 * An answer that may take minutes. Past `quietMs`, a space goes out now and then, so that nothing
 * between the Worker and the app takes a silent connection for a dead one: JSON reads spaces as
 * nothing. The status left with the first one: it is then 200 whatever comes, and an error is told
 * by its body alone.
 */
export async function whenReady(
  answer: Promise<Response>,
  headers?: HeadersInit,
  quietMs = 20_000,
): Promise<Response> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const quiet = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), quietMs);
  });
  const soon = await Promise.race([answer, quiet]);
  clearTimeout(timer);
  if (soon) return soon;

  const space = new TextEncoder().encode(' ');
  let beat: ReturnType<typeof setInterval> | undefined;
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(space);
      beat = setInterval(() => controller.enqueue(space), quietMs);
      try {
        const response = await answer;
        controller.enqueue(new Uint8Array(await response.arrayBuffer()));
        controller.close();
      } finally {
        clearInterval(beat);
      }
    },
    cancel() {
      clearInterval(beat);
    },
  });
  const all = new Headers(headers);
  all.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(body, { status: 200, headers: all });
}

export function errorBody(code: ApiErrorCode, message: string): ApiErrorBody {
  return { error: { code, message } };
}

/**
 * CORS headers for an allowed origin, or null. The Origin header only drives CORS: it is never an
 * authentication (spec 12).
 */
export function corsHeaders(
  origin: string | null,
  allowedOrigins: readonly string[],
): Record<string, string> | null {
  if (!origin || !allowedOrigins.includes(origin)) return null;
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export function bearerToken(request: Request): string | null {
  const header = request.headers.get('Authorization');
  const match = header ? /^Bearer\s+(\S+)$/i.exec(header) : null;
  return match?.[1] ?? null;
}

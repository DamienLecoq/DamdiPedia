import { afterEach, describe, expect, it, vi } from 'vitest';
import { R2_BUCKET, r2Store } from '../src/backup-lib';

const settings = {
  // As the dashboard shows it with the bucket: only the account's part is kept.
  endpoint: `https://account.r2.cloudflarestorage.com/${R2_BUCKET}`,
  accessKeyId: 'key-id',
  secretAccessKey: 'key-secret',
};
const key = 'b0a3c1e2-0000-4000-8000-000000000001/f1e2d3c4-0000-4000-8000-000000000002';

function answer(status: number, body: string | null = null): Response {
  return new Response(body, { status });
}

/** Stands in for R2: records each request the store sends, answers with the given responses. */
function stubFetch(...answers: (Response | Error)[]) {
  const sent: Request[] = [];
  const fetch = vi.fn((request: Request) => {
    sent.push(request);
    const next = answers.shift() ?? answer(500);
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  });
  vi.stubGlobal('fetch', fetch);
  return sent;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the files on R2, for the backup', () => {
  it('reads a file by its key, with a request signed for the S3 API of R2', async () => {
    const sent = stubFetch(answer(200, '%PDF-1.7 tab'));
    const content = await r2Store(settings).read(key);

    expect(new TextDecoder().decode(content ?? new Uint8Array())).toBe('%PDF-1.7 tab');
    const [request] = sent;
    expect(request?.method).toBe('GET');
    expect(request?.url).toBe(`https://account.r2.cloudflarestorage.com/${R2_BUCKET}/${key}`);
    expect(request?.headers.get('authorization')).toMatch(
      /^AWS4-HMAC-SHA256 Credential=key-id\/\d{8}\/auto\/s3\/aws4_request, /,
    );
    expect(request?.headers.get('x-amz-content-sha256')).toBe('UNSIGNED-PAYLOAD');
    expect(request?.headers.get('authorization')).not.toContain('key-secret');
  });

  it('says a file is missing, but stops when the bucket itself is', async () => {
    stubFetch(answer(404, '<Error><Code>NoSuchKey</Code></Error>'));
    expect(await r2Store(settings).read(key)).toBeNull();

    stubFetch(answer(404, '<Error><Code>NoSuchBucket</Code></Error>'));
    await expect(r2Store(settings).read(key)).rejects.toThrow(/introuvable sur R2/);
  });

  it('checks the bucket before anything, and names the token when it is refused', async () => {
    const sent = stubFetch(answer(200, '<ListBucketResult/>'), answer(403, 'AccessDenied'));
    await r2Store(settings).check();
    expect(sent[0]?.url).toBe(
      `https://account.r2.cloudflarestorage.com/${R2_BUCKET}?list-type=2&max-keys=1`,
    );
    await expect(r2Store(settings).check()).rejects.toThrow(/accès refusé.*R2_ACCESS_KEY_ID/);
  });

  it('writes a file back with its type', async () => {
    const sent = stubFetch(answer(200), answer(403));
    await r2Store(settings).write(key, new TextEncoder().encode('%PDF-1.7 tab'), 'application/pdf');

    const [request] = sent;
    expect(request?.method).toBe('PUT');
    expect(request?.headers.get('content-type')).toBe('application/pdf');
    expect(await request?.text()).toBe('%PDF-1.7 tab');
    await expect(
      r2Store(settings).write(key, new Uint8Array([1]), 'application/pdf'),
    ).rejects.toThrow(/refusé : accès refusé/);
  });

  it('tries once more after a network failure', async () => {
    stubFetch(new TypeError('fetch failed'), answer(200, 'ok'));
    expect(await r2Store(settings).read(key)).not.toBeNull();

    stubFetch(new TypeError('fetch failed'), new TypeError('fetch failed'));
    await expect(r2Store(settings).read(key)).rejects.toThrow('fetch failed');
  });

  it('refuses an address that is not one', () => {
    expect(() => r2Store({ ...settings, endpoint: 'account.r2' })).toThrow(/R2_ENDPOINT/);
  });
});

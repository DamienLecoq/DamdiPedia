import { describe, expect, it } from 'vitest';
import { apiEnvSchema, ConfigError, parseConfig, webEnvSchema } from '../src/config';

const validApiEnv = {
  SUPABASE_URL: 'https://abcd.supabase.co/',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
  ALLOWED_ORIGINS: 'https://damdipedia.example.workers.dev, http://localhost:5173',
  GEMINI_API_KEY: 'secret-value-123',
  GEMINI_MODEL: 'gemini-test',
};

describe('parseConfig', () => {
  it('accepts a complete web configuration and trims trailing slashes', () => {
    const env = parseConfig(
      webEnvSchema,
      {
        VITE_SUPABASE_URL: 'https://abcd.supabase.co/',
        VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
        VITE_API_URL: 'https://api.example.workers.dev/',
        MODE: 'production',
      },
      'web',
    );
    expect(env).toEqual({
      VITE_SUPABASE_URL: 'https://abcd.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
      VITE_API_URL: 'https://api.example.workers.dev',
    });
  });

  it('names every missing variable', () => {
    expect(() => parseConfig(webEnvSchema, {}, 'web')).toThrowError(
      new ConfigError('web', [
        'VITE_SUPABASE_URL',
        'VITE_SUPABASE_PUBLISHABLE_KEY',
        'VITE_API_URL',
      ]),
    );
  });

  it('rejects non-http URLs', () => {
    expect(() =>
      parseConfig(
        webEnvSchema,
        {
          VITE_SUPABASE_URL: 'ftp://abcd.supabase.co',
          VITE_SUPABASE_PUBLISHABLE_KEY: 'key',
          VITE_API_URL: 'https://api.example.workers.dev',
        },
        'web',
      ),
    ).toThrowError(/VITE_SUPABASE_URL/);
  });

  it('parses the allowed origins into a list', () => {
    const config = parseConfig(apiEnvSchema, validApiEnv, 'api');
    expect(config.ALLOWED_ORIGINS).toEqual([
      'https://damdipedia.example.workers.dev',
      'http://localhost:5173',
    ]);
  });

  it('rejects an origin with a path', () => {
    expect(() =>
      parseConfig(
        apiEnvSchema,
        { ...validApiEnv, ALLOWED_ORIGINS: 'https://app.example.com/home' },
        'api',
      ),
    ).toThrowError(/ALLOWED_ORIGINS/);
  });

  it('never puts a value in the error message', () => {
    const invalid = {
      ...validApiEnv,
      GEMINI_MODEL: '',
      SUPABASE_URL: 'not a url secret-value-123',
    };
    try {
      parseConfig(apiEnvSchema, invalid, 'api');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      const message = (error as ConfigError).message;
      expect(message).toContain('GEMINI_MODEL');
      expect(message).toContain('SUPABASE_URL');
      expect(message).not.toContain('secret-value-123');
    }
  });
});

/** The provider refused the call because the free quota is used up. */
export class AiQuotaError extends Error {
  constructor() {
    super('Quota IA atteint');
    this.name = 'AiQuotaError';
  }
}

/** Any other provider failure. The message never contains the API key. */
export class AiProviderError extends Error {
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'AiProviderError';
    this.status = status;
  }
}

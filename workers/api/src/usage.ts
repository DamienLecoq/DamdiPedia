import type { AiUsageRecord, LibrarianStore } from './librarian/store';

/** Logs an AI call (spec 8.1, `ai_usage`). A failure to log never fails what the user asked. */
export async function logUsage(
  store: Pick<LibrarianStore, 'logUsage'>,
  record: AiUsageRecord,
): Promise<void> {
  try {
    await store.logUsage(record);
  } catch (error) {
    console.error('AI usage not logged', error instanceof Error ? error.message : error);
  }
}

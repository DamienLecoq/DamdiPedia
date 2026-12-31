import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Outlet } from 'react-router';
import { CaptureShortcut } from '@/capture/CaptureShortcut';
import { KeptDays } from '@/calendar/KeptDays';
import { KeptCaptures } from '@/capture/KeptCaptures';
import { KeptEdits } from '@/entry/KeptEdits';
import { queryKeys } from '@/data/queries';
import { useTranscriptionGuard } from '@/entry/transcription';
import { OfflineNotice } from '@/pwa/OfflineNotice';
import { usePwa } from '@/pwa/state';
import { UpdateBanner } from '@/pwa/UpdateBanner';
import { cn } from '@/lib/utils';
import { SearchPalette } from '@/search/SearchPalette';
import { useServices } from '@/services';
import { BottomBar, Sidebar } from './Sidebar';

export function AppLayout() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  const { updateReady } = usePwa();
  // A transcription goes on from page to page: closing the tab asks first.
  useTranscriptionGuard();
  // What files left behind (deleted with their entry by the nightly purge, or a send that
  // stopped) is deleted from the storage, quietly: it is tried again next time. Then the files
  // still in Supabase Storage move to R2, a few each time the app opens; their links are made
  // again.
  useEffect(() => {
    void repo
      .cleanUpFiles()
      .catch(() => 0)
      .then(() => repo.moveFiles())
      .then((moved) => {
        if (moved === 0) return;
        void queryClient.invalidateQueries({ queryKey: queryKeys.allFileUrls });
        void queryClient.invalidateQueries({ queryKey: queryKeys.allPictures });
      })
      .catch(() => undefined);
  }, [repo, queryClient]);

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <Sidebar />
      {/* Room below the page for the bottom bar of a phone, and for the update notice, which
          floats over its bottom. Above it, room for the notch of an installed app. */}
      <main
        className={cn(
          'min-w-0 flex-1 px-4 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-[calc(6rem+env(safe-area-inset-bottom))] md:px-8 md:pt-10 md:pb-14',
          updateReady && 'pb-[calc(13rem+env(safe-area-inset-bottom))] md:pb-32',
        )}
      >
        {/* A page that needs more room than a text says so with `data-wide` (the calendar). */}
        <div className="mx-auto flex max-w-[680px] flex-col gap-7 has-[[data-wide]]:max-w-[1160px]">
          <OfflineNotice />
          <KeptCaptures />
          <KeptEdits />
          <KeptDays />
          <Outlet />
        </div>
      </main>
      <CaptureShortcut />
      <SearchPalette />
      <UpdateBanner />
      <BottomBar />
    </div>
  );
}

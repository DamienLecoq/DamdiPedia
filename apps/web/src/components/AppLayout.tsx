import { useEffect } from 'react';
import { Outlet } from 'react-router';
import { CaptureShortcut } from '@/capture/CaptureShortcut';
import { useTranscriptionGuard } from '@/entry/transcription';
import { OfflineNotice } from '@/pwa/OfflineNotice';
import { usePwa } from '@/pwa/state';
import { UpdateBanner } from '@/pwa/UpdateBanner';
import { cn } from '@/lib/utils';
import { SearchPalette } from '@/search/SearchPalette';
import { useServices } from '@/services';
import { Sidebar, TopBar } from './Sidebar';

export function AppLayout() {
  const { repo } = useServices();
  const { updateReady } = usePwa();
  // A transcription goes on from page to page: closing the tab asks first.
  useTranscriptionGuard();
  // What files left behind (deleted with their entry by the nightly purge, or a send that
  // stopped) is deleted from the storage, quietly: it is tried again next time.
  useEffect(() => {
    void repo.cleanUpFiles().catch(() => 0);
  }, [repo]);

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <TopBar />
      <Sidebar />
      {/* Room below the page for the update notice, which floats over its bottom. */}
      <main
        className={cn(
          'min-w-0 flex-1 px-4 pt-6 pb-10 md:px-8 md:pt-10 md:pb-14',
          updateReady && 'pb-36 md:pb-32',
        )}
      >
        <div className="mx-auto flex max-w-[680px] flex-col gap-7">
          <OfflineNotice />
          <Outlet />
        </div>
      </main>
      <CaptureShortcut />
      <SearchPalette />
      <UpdateBanner />
    </div>
  );
}

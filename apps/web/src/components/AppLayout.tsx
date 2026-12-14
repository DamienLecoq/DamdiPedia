import { Outlet } from 'react-router';
import { CaptureShortcut } from '@/capture/CaptureShortcut';
import { SearchPalette } from '@/search/SearchPalette';
import { Sidebar, TopBar } from './Sidebar';

export function AppLayout() {
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <TopBar />
      <Sidebar />
      <main className="min-w-0 flex-1 px-4 pt-6 pb-10 md:px-8 md:pt-10 md:pb-14">
        <div className="mx-auto flex max-w-[680px] flex-col gap-7">
          <Outlet />
        </div>
      </main>
      <CaptureShortcut />
      <SearchPalette />
    </div>
  );
}

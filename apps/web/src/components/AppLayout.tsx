import { Outlet } from 'react-router';
import { Sidebar } from './Sidebar';

export function AppLayout() {
  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <main className="min-w-0 flex-1 px-8 pt-10 pb-14">
        <div className="mx-auto flex max-w-[680px] flex-col gap-7">
          <Outlet />
        </div>
      </main>
    </div>
  );
}

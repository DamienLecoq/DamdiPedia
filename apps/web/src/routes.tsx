import type { RouteObject } from 'react-router';
import { RequireAuth } from './auth/RequireAuth';
import { AppLayout } from './components/AppLayout';
import { CalendarPage } from './pages/CalendarPage';
import { ConsentPage } from './pages/ConsentPage';
import { EntryPage } from './pages/EntryPage';
import { InboxPage } from './pages/InboxPage';
import { JournalPage } from './pages/JournalPage';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { SearchPage } from './pages/SearchPage';
import { SharePage } from './pages/SharePage';
import { SettingsPage } from './pages/SettingsPage';
import { SpaceDashboardPage } from './pages/SpaceDashboardPage';
import { SpacePage } from './pages/SpacePage';
import { SpaceSettingsPage } from './pages/SpaceSettingsPage';
import { TodayPage } from './pages/TodayPage';
import { TrashPage } from './pages/TrashPage';
import { TrainingPage } from './training/TrainingPage';
import { TypeEditorPage } from './pages/TypeEditorPage';
import { TypesPage } from './pages/TypesPage';

export const routes: RouteObject[] = [
  { path: '/connexion', element: <LoginPage /> },
  {
    element: <RequireAuth />,
    children: [
      // Asked by the OAuth server when Claude signs in (spec 9): outside the app's layout.
      { path: 'oauth/consent', element: <ConsentPage /> },
      // A training takes the whole screen (spec 7), outside the app's layout.
      { path: 'entrainements/:trainingId', element: <TrainingPage /> },
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <TodayPage /> },
          { path: 'journal', element: <JournalPage /> },
          { path: 'calendrier', element: <CalendarPage /> },
          { path: 'a-ranger', element: <InboxPage /> },
          { path: 'chercher', element: <SearchPage /> },
          // Where a share from another app lands (manifest share_target, step 8).
          { path: 'partager', element: <SharePage /> },
          { path: 'espaces/:spaceId', element: <SpacePage /> },
          { path: 'espaces/:spaceId/reglages', element: <SpaceSettingsPage /> },
          { path: 'espaces/:spaceId/tableau-de-bord', element: <SpaceDashboardPage /> },
          { path: 'fiches/:entryId', element: <EntryPage /> },
          { path: 'corbeille', element: <TrashPage /> },
          { path: 'reglages', element: <SettingsPage /> },
          { path: 'reglages/types', element: <TypesPage /> },
          { path: 'reglages/types/:typeId', element: <TypeEditorPage /> },
        ],
      },
    ],
  },
  { path: '*', element: <NotFoundPage /> },
];

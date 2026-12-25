import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { useState } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { AuthProvider } from './auth/AuthProvider';
import { createCachePersister, indexedDbStore, offlineCacheOptions } from './lib/offline-cache';
import { createQueryClient } from './lib/query-client';
import { listenForLaunch } from './pwa/launch';
import { routes } from './routes';
import { ServicesContext, type Services } from './services';

const router = createBrowserRouter(routes);
listenForLaunch((path) => void router.navigate(path));

export function App({ services }: { services: Services }) {
  const [queryClient] = useState(createQueryClient);
  // What was read is kept on this device for the account signed in, and shown without a network.
  const [cacheOptions] = useState(() =>
    offlineCacheOptions(
      createCachePersister(indexedDbStore(), () => services.storedSession()?.user.id ?? null),
      __APP_VERSION__.id,
    ),
  );

  return (
    <ServicesContext value={services}>
      <PersistQueryClientProvider client={queryClient} persistOptions={cacheOptions}>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </PersistQueryClientProvider>
    </ServicesContext>
  );
}

import { QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { AuthProvider } from './auth/AuthProvider';
import { createQueryClient } from './lib/query-client';
import { routes } from './routes';
import { ServicesContext, type Services } from './services';

const router = createBrowserRouter(routes);

export function App({ services }: { services: Services }) {
  const [queryClient] = useState(createQueryClient);

  return (
    <ServicesContext value={services}>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </QueryClientProvider>
    </ServicesContext>
  );
}

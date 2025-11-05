import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useMemo } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';

import { Layout } from './components/Layout';
import { DashboardPage } from './pages/DashboardPage';
import { JourneyPlannerPage } from './pages/JourneyPlannerPage';
import { RouteDetailsPage } from './pages/RouteDetailsPage';

const queryClient = new QueryClient();

// Render the root application router.
export function App(): JSX.Element {
  const memoizedClient = useMemo(() => queryClient, []);

  return (
    <QueryClientProvider client={memoizedClient}>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<DashboardPage />} />
            <Route path="journey" element={<JourneyPlannerPage />} />
            <Route path="routes/:routeId" element={<RouteDetailsPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;

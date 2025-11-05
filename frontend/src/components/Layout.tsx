import { Link, Outlet, useLocation } from 'react-router-dom';
import { useMemo } from 'react';

const NAV_ITEMS = [
  { title: 'Live Dashboard', path: '/' },
  { title: 'Journey Planner', path: '/journey' },
];

// Determine the active tab index based on the current URL.
function useActiveTabIndex(): number {
  const location = useLocation();
  const path = location.pathname;
  return useMemo(() => {
    const foundIndex = NAV_ITEMS.findIndex((item) =>
      path === '/' ? item.path === '/' : path.startsWith(item.path)
    );
    return foundIndex >= 0 ? foundIndex : 0;
  }, [path]);
}

// Render the primary layout shell with navigation and routed content.
export function Layout(): JSX.Element {
  const activeIndex = useActiveTabIndex();

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="bg-white shadow-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link to="/" className="text-xl font-semibold text-primary">
            Kathmandu Transit Tracker
          </Link>
          <nav className="flex gap-2">
            {NAV_ITEMS.map((item, index) => (
              <Link
                key={item.path}
                to={item.path}
                className={`rounded px-4 py-2 font-medium transition-colors ${
                  index === activeIndex
                    ? 'bg-primary text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                {item.title}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-6">
        <Outlet />
      </main>
    </div>
  );
}

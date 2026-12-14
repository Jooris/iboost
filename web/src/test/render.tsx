import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { AuthProvider } from '../auth/AuthProvider';
import { I18nProvider } from '../i18n/I18nProvider';

/** Answers fetch calls from a table of `METHOD /path` → [status, body]. Records the calls, with their query if they have one. */
export function fakeApi(routes: Record<string, [number, unknown] | ((body: unknown) => [number, unknown])>) {
  const calls: { method: string; path: string; body: unknown; query?: Record<string, string> }[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://app.test');
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body;
    calls.push({ method, path: url.pathname, body, ...(url.search ? { query: Object.fromEntries(url.searchParams) } : {}) });
    const route = routes[`${method} ${url.pathname}`];
    const [status, data] = typeof route === 'function' ? route(body) : (route ?? [404, { message: 'Not found' }]);
    return new Response(status === 204 ? null : JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  return calls;
}

/** Renders `ui` at `path` (matched by `pattern`, if it has parameters), signed in as whoever GET /api/auth/me returns. */
export function renderApp(ui: ReactNode, { path = '/', pattern, routes = [] }: { path?: string; pattern?: string; routes?: [string, ReactNode][] } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path={pattern ?? path.split('?')[0]} element={ui} />
              {routes.map(([p, el]) => (
                <Route key={p} path={p} element={el} />
              ))}
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

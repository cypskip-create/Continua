import { warmBrowserSession } from './integrations/continua/browserClient';
import { prefetchRoute } from './lib/routePrefetch';

// Start session check & current route chunk prefetch immediately at module eval,
// before React finishes mounting — while keeping static imports in bootstrap.js so
// Vite emits <link rel="modulepreload"> tags for vendor & main bundles in index.html.
if (document.visibilityState === 'visible') warmBrowserSession();
prefetchRoute(window.location.pathname);

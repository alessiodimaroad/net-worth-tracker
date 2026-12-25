import type { NextConfig } from "next";

const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  {
    // Report-Only on purpose: observe violations in the browser console
    // before enforcing. Promote to Content-Security-Policy in a follow-up.
    key: 'Content-Security-Policy-Report-Only',
    value: [
      "default-src 'self'",
      // Next.js inline runtime + styled JSX need unsafe-inline until nonces are wired
      "script-src 'self' 'unsafe-inline' https://apis.google.com",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https:",
      "font-src 'self' data:",
      // Firebase Auth + Firestore + Identity Toolkit + FCM
      "connect-src 'self' https://*.googleapis.com https://*.firebaseapp.com https://*.firebaseio.com wss://*.firebaseio.com",
      "frame-src 'self' https://*.firebaseapp.com",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
  },
];

const nextConfig: NextConfig = {
  // Standalone mode copies only the files needed to run in production,
  // skipping the full node_modules — cuts Docker image size significantly.
  output: "standalone",
  // Next refuses to start a second `next dev` for the same project directory, whatever the port,
  // because the lock lives inside the build dir. The Playwright suite (`npm run dev:e2e`) sets this
  // to `.next-e2e` so it can run against the emulators while a normal dev server is still up.
  // Unset everywhere else → the default `.next`.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  // The dev-tools badge floats bottom-left and covers bottom-left buttons at 390px (a dialog's «Calcola»),
  // so a click lands on `<nextjs-portal>` and times out. Off for the e2e server only (2026-10-11).
  // `devIndicators: false` is not enough since Next 16.4: when the installed version has a security advisory the
  // dev tools add a «1 Insight» badge in the same corner, outside that switch (outside CI, which skips the check) —
  // it covered the buttons in motion.layout.spec.ts and allocation.mobile.spec.ts. `agentUpgrade: false` stops the
  // advisory query on the e2e server only (2026-10-23).
  ...(process.env.NEXT_DIST_DIR === '.next-e2e'
    ? { devIndicators: false as const, experimental: { agentUpgrade: false as const } }
    : {}),
  allowedDevOrigins: ['192.168.1.114'],
  // The React Compiler memoizes every component and hook (babel-plugin-react-compiler, applied by
  // Next only to files with JSX or hooks). On since 2026-10-05; the before/after census is in
  // doc/guide/velocita.md § Il census. Rollback is this line. A component it cannot compile is skipped whole
  // and in silence, and `npm run lint` does not see most of the causes:
  // __tests__/reactCompilerCoverage.test.ts is the map (AGENTS.md § Motion).
  reactCompiler: true,
  // Addresses of pages that moved: the query travels with the redirect (a period, a focused category).
  // Analisi spese is a tab of Cashflow since 2026-12-25 (doc/cashflow-revisione/README.md, D-CF50).
  async redirects() {
    return [{ source: '/dashboard/analisi', destination: '/dashboard/cashflow?tab=analisi', permanent: false }];
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;

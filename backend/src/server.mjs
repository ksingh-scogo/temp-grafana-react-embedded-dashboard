import express from 'express';
import session from 'express-session';
import cors from 'cors';
import { OAuth2Client } from 'google-auth-library';
import { createProxyMiddleware } from 'http-proxy-middleware';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: join(__dirname, '..', '..', '.env') });

const app = express();
const PORT = 3001;
const GRAFANA_URL = 'http://localhost:3100';

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

// ─── Email-to-Org mapping ───────────────────────────────────────────────────
const EMAIL_ORG_MAP = {
  // 'user@globex.com': 3,
  // '@globex.com': 3,
};
const DEFAULT_ORG_ID = 1;

const ORG_DASHBOARD_MAP = {
  1: { uid: 'acme-infra', name: 'Acme Corp' },
  3: { uid: 'globex-infra', name: 'Globex Inc' },
};

function getOrgForEmail(email) {
  if (EMAIL_ORG_MAP[email]) return EMAIL_ORG_MAP[email];
  const domain = email.split('@')[1];
  if (EMAIL_ORG_MAP[`@${domain}`]) return EMAIL_ORG_MAP[`@${domain}`];
  return DEFAULT_ORG_ID;
}

// ─── Grafana Admin API helpers ──────────────────────────────────────────────
const GRAFANA_ADMIN_AUTH = Buffer.from(
  `admin:${process.env.GRAFANA_ADMIN_PASSWORD || 'admin'}`
).toString('base64');

const syncedUsers = new Map();

async function ensureUserInOrg(email, orgId) {
  const cacheKey = `${email}:${orgId}`;
  if (syncedUsers.get(cacheKey)) return;
  try {
    const lookupRes = await fetch(
      `${GRAFANA_URL}/api/users/lookup?loginOrEmail=${encodeURIComponent(email)}`,
      { headers: { Authorization: `Basic ${GRAFANA_ADMIN_AUTH}` } }
    );
    if (!lookupRes.ok) return;
    const grafanaUser = await lookupRes.json();

    const addRes = await fetch(`${GRAFANA_URL}/api/orgs/${orgId}/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Basic ${GRAFANA_ADMIN_AUTH}` },
      body: JSON.stringify({ loginOrEmail: email, role: 'Viewer' }),
    });
    if (addRes.ok || addRes.status === 409) {
      await fetch(`${GRAFANA_URL}/api/users/${grafanaUser.id}/using/${orgId}`, {
        method: 'POST',
        headers: { Authorization: `Basic ${GRAFANA_ADMIN_AUTH}` },
      });
      syncedUsers.set(cacheKey, true);
    }
  } catch (err) {
    console.error('Org sync error:', err.message);
  }
}

// ─── Session config (shared by both API and Grafana proxy) ──────────────────
const sessionMiddleware = session({
  secret: process.env.SESSION_SECRET || 'dev-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: false,
    maxAge: 1000 * 60 * 60 * 4,
  },
});

// ─── Grafana proxy (must be registered BEFORE body parsers) ─────────────────
// http-proxy-middleware needs raw request bodies, so it goes first.
// CSS to hide all Grafana navigation, leaving only panels + time controls
const GRAFANA_HIDE_CSS = `<style>
  /* Hide sidebar nav */
  .main-view nav, [class*="sidemenu"], [class*="NavBar"], [aria-label="Navigation"] { display: none !important; }
  /* Hide top header/breadcrumbs */
  header, [class*="page-toolbar"], [class*="NavToolbar"] { display: none !important; }
  /* Expand main content to fill space */
  .main-view, [class*="page-container"], [class*="dashboard-content"],
  [class*="react-grid-layout"] { margin: 0 !important; padding: 0 !important; }
  .main-view { padding-top: 0 !important; }
  /* Show ONLY the time picker toolbar and panels */
  [class*="DashNav"] { display: flex !important; justify-content: flex-end; background: #181b1f; padding: 4px 8px; }
  /* Hide share, star, and other buttons in the dash nav */
  [class*="DashNav"] > :not([class*="DashNavTimeControls"]) > button { display: none !important; }
  [class*="DashNav"] [aria-label="Mark as favorite"],
  [class*="DashNav"] [aria-label="Share"],
  [class*="DashNav"] [aria-label="Toggle top search bar"],
  [class*="DashNav"] [aria-label="Enable kiosk mode"] { display: none !important; }
  /* Keep kiosk mode exit button hidden */
  [class*="kiosk-exit"] { display: none !important; }
</style>`;

const grafanaProxyMiddleware = createProxyMiddleware({
  target: GRAFANA_URL,
  changeOrigin: true,
  ws: true,
  selfHandleResponse: true,
  on: {
    proxyReq: (proxyReq, req) => {
      if (req.session?.user) {
        proxyReq.setHeader('X-WEBAUTH-USER', req.session.user.email);
        proxyReq.setHeader('X-Grafana-Org-Id', String(req.session.user.orgId));
      }
    },
    proxyRes: (proxyRes, req, res) => {
      const contentType = proxyRes.headers['content-type'] || '';

      // For HTML responses (dashboard pages), inject our CSS
      if (contentType.includes('text/html') && req.path.startsWith('/d/')) {
        // Copy headers
        Object.keys(proxyRes.headers).forEach((key) => {
          if (key !== 'content-length' && key !== 'content-encoding') {
            res.setHeader(key, proxyRes.headers[key]);
          }
        });
        res.statusCode = proxyRes.statusCode;

        let body = '';
        proxyRes.on('data', (chunk) => { body += chunk.toString(); });
        proxyRes.on('end', () => {
          // Inject CSS before </head>
          body = body.replace('</head>', `${GRAFANA_HIDE_CSS}</head>`);
          res.end(body);
        });
      } else {
        // For non-HTML (JS, CSS, API JSON), pipe directly
        Object.keys(proxyRes.headers).forEach((key) => {
          res.setHeader(key, proxyRes.headers[key]);
        });
        res.statusCode = proxyRes.statusCode;
        proxyRes.pipe(res);
      }
    },
  },
});

// ─── Admin Grafana proxy (for demo: browse Grafana UI as admin) ─────────────
// Runs on port 3002 — full Grafana UI with admin auth, no path prefix issues.
// Open http://localhost:3002 to browse Grafana as admin.
const adminApp = express();
adminApp.use(createProxyMiddleware({
  target: GRAFANA_URL,
  changeOrigin: true,
  ws: true,
  on: {
    proxyReq: (proxyReq) => {
      proxyReq.setHeader('X-WEBAUTH-USER', 'admin');
    },
  },
}));
adminApp.listen(3002, () => {
  console.log('Admin Grafana UI at http://localhost:3002 (demo only)');
});

// Grafana catch-all proxy: proxies everything except /api/auth/* to Grafana.
// Auth is required for dashboard pages; static assets pass through with auth headers if session exists.
app.all('/*', sessionMiddleware, async (req, res, next) => {
  const path = req.path;

  // Our own API auth routes — skip to Express handlers below
  if (path.startsWith('/api/auth')) return next();

  // Dashboard pages require authentication
  if (path.startsWith('/d/')) {
    if (!req.session?.user) return res.status(401).send('Not authenticated');
    await ensureUserInOrg(req.session.user.email, req.session.user.orgId);
  }

  // Proxy everything else to Grafana (static assets, Grafana API, etc.)
  // Auth headers are injected in proxyReq if session exists
  grafanaProxyMiddleware(req, res, next);
});

// ─── Our API routes (with body parsing) ─────────────────────────────────────
app.use(
  cors({
    origin: 'http://localhost:5173',
    credentials: true,
  })
);
app.use(sessionMiddleware);
app.use(express.json());

app.post('/api/auth/google', async (req, res) => {
  try {
    const { credential } = req.body;
    if (!credential) return res.status(400).json({ error: 'Missing credential' });
    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    const orgId = getOrgForEmail(payload.email);
    const org = ORG_DASHBOARD_MAP[orgId];
    req.session.user = {
      email: payload.email, name: payload.name, picture: payload.picture,
      orgId, dashboardUid: org.uid, orgName: org.name,
    };
    res.json(req.session.user);
  } catch (err) {
    console.error('Google auth error:', err.message);
    res.status(401).json({ error: 'Invalid Google token' });
  }
});

app.post('/api/auth/dev-login', (req, res) => {
  const { email, name, orgId: requestedOrgId } = req.body;
  if (!email) return res.status(400).json({ error: 'Missing email' });
  const orgId = requestedOrgId && ORG_DASHBOARD_MAP[requestedOrgId] ? requestedOrgId : getOrgForEmail(email);
  const org = ORG_DASHBOARD_MAP[orgId];
  req.session.user = {
    email, name: name || email.split('@')[0], picture: null,
    orgId, dashboardUid: org.uid, orgName: org.name,
  };
  console.log(`[DEV] Mock login: ${email} -> Org ${orgId} (${org.name})`);
  res.json(req.session.user);
});

app.get('/api/auth/me', (req, res) => {
  if (!req.session.user) return res.status(401).json({ error: 'Not authenticated' });
  res.json(req.session.user);
});

app.post('/api/auth/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.post('/api/auth/switch-org', (req, res) => {
  if (!req.session.user) return res.status(401).json({ error: 'Not authenticated' });
  const { orgId } = req.body;
  const org = ORG_DASHBOARD_MAP[orgId];
  if (!org) return res.status(400).json({ error: 'Invalid org ID' });
  req.session.user.orgId = orgId;
  req.session.user.dashboardUid = org.uid;
  req.session.user.orgName = org.name;
  syncedUsers.delete(`${req.session.user.email}:${orgId}`);
  res.json(req.session.user);
});

// ─── Start server ───────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`Backend listening on http://localhost:${PORT}`);
  console.log(`Grafana proxy at http://localhost:${PORT}/d/<dashboard-uid>`);
  console.log(`Google Client ID: ${process.env.GOOGLE_CLIENT_ID ? 'configured' : 'NOT SET'}`);
});

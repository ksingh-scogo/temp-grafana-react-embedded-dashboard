# Secure Grafana OSS Embedding in React — Implementation Guide

## Problem Statement

Our previous approach embedded Grafana dashboards via public iframes. This had critical security flaws:

1. **All dashboards were publicly accessible** — anyone with the URL could view customer data
2. **No tenant isolation** — Customer A could see Customer B's dashboards
3. **No SSO integration** — Grafana's own login was separate from our app's Google SSO
4. **The engineering team believed** Grafana OSS could not be embedded with SSO authentication

This document explains how we solved all of these problems using **Grafana OSS (free, open source)** — no Enterprise license required.

---

## Architecture Overview

```
┌───────────────┐      ┌─────────────────────────┐      ┌──────────────────┐
│  React App    │─────▶│  Express Backend         │─────▶│ Grafana (Docker) │
│  (Port 5173)  │      │  (Port 3001)             │      │ (Port 3100)      │
│               │      │                          │      │                  │
│  Google SSO   │      │  1. Verify Google JWT    │      │  Auth Proxy ON   │
│  login button │      │  2. Create session       │      │  Embedding ON    │
│               │      │  3. Proxy to Grafana     │      │  Multi-org       │
│  iframe ──────┼──────┼──▶ with auth headers:    │      │  configured      │
│  (dashboard)  │      │     X-WEBAUTH-USER       │      │                  │
│               │      │     X-Grafana-Org-Id     │      │  NOT exposed     │
│               │      │  4. Inject CSS to hide   │      │  publicly        │
│               │      │     Grafana UI chrome    │      │                  │
└───────────────┘      └─────────────────────────┘      └──────────────────┘
```

**Key principle**: Grafana is NEVER exposed to the public internet. All requests go through the Express backend, which acts as both an authentication gateway and a reverse proxy.

---

## How Authentication Works

### The Flow

1. User clicks "Sign in with Google" in the React app
2. Google returns a JWT credential to the frontend
3. Frontend sends the JWT to the backend (`POST /api/auth/google`)
4. Backend verifies the JWT with Google's servers using `google-auth-library`
5. Backend creates a session (express-session) containing the user's email and org mapping
6. React app renders an `<iframe>` pointing to `http://localhost:3001/d/<dashboard-uid>?kiosk`
7. The iframe request hits the Express backend (same origin), so the session cookie is sent automatically
8. Backend's proxy middleware checks the session, then forwards the request to Grafana with:
   - `X-WEBAUTH-USER: user@example.com` (the authenticated email)
   - `X-Grafana-Org-Id: 1` (the user's tenant org)
9. Grafana's **Auth Proxy** feature trusts these headers and serves the dashboard
10. If there is no valid session, the backend returns HTTP 401 — the iframe shows nothing

### Key Grafana Feature: Auth Proxy

Grafana OSS has a built-in feature called `auth.proxy` that delegates authentication to a reverse proxy. When enabled, Grafana trusts the `X-WEBAUTH-USER` header and automatically creates/logs in users without showing its own login page.

**Configuration** (`grafana.ini`):

```ini
[auth.proxy]
enabled = true
header_name = X-WEBAUTH-USER
header_property = email
auto_sign_up = true
enable_login_token = true
```

- `header_name`: Grafana reads the user identity from this HTTP header
- `header_property = email`: The header value is treated as an email address
- `auto_sign_up = true`: Users are auto-created in Grafana on first access
- `enable_login_token = true`: Grafana issues a session cookie after the first authenticated request

**Security**: In production, set `whitelist` to restrict which IP addresses can send this header, preventing spoofing. In our setup, Grafana is not exposed publicly — only the backend can reach it.

---

## How Multi-Tenant Isolation Works

### Grafana Organizations

Grafana OSS supports **multiple organizations** — isolated workspaces with their own dashboards, data sources, users, and permissions. A user in Org 1 cannot see dashboards in Org 3.

We create one Grafana org per customer/tenant:

| Org ID | Org Name   | Dashboard                          |
|--------|------------|-------------------------------------|
| 1      | Acme Corp  | Acme Corp - Infrastructure          |
| 3      | Globex Inc | Globex Inc - Markets & Finance      |

### User-to-Org Mapping

The Express backend maintains a mapping of user emails (or domains) to Grafana org IDs:

```javascript
const EMAIL_ORG_MAP = {
  '@acme.com': 1,      // All @acme.com users → Acme Corp org
  '@globex.com': 3,    // All @globex.com users → Globex Inc org
};
```

When a user logs in via Google SSO, the backend looks up their email, determines their org, and stores it in the session.

### The X-Grafana-Org-Id Header

On every proxied request, the backend injects:

```
X-Grafana-Org-Id: <org-id>
```

This tells Grafana to scope the request to that specific organization. The user can only see dashboards, data sources, and alerts belonging to their org.

### Ensuring Users Belong to the Org

Before proxying, the backend calls the Grafana Admin API to:

1. Look up the user in Grafana (`GET /api/users/lookup?loginOrEmail=...`)
2. Add them to the target org (`POST /api/orgs/:orgId/users`)
3. Switch their active org (`POST /api/users/:userId/using/:orgId`)

This is cached so it only happens once per user-org combination.

---

## How We Hide Grafana's UI Chrome

Customers should see only the dashboard panels, time picker, and refresh controls — not Grafana's sidebar, header, breadcrumbs, or navigation links.

### Method 1: Kiosk Mode

Grafana has a built-in kiosk mode activated by the `?kiosk` query parameter:

```
http://localhost:3001/d/acme-infra?orgId=1&kiosk
```

This hides most of the UI chrome (sidebar, top nav, breadcrumbs).

### Method 2: CSS Injection via Proxy

For any remaining UI elements that kiosk mode doesn't hide, the backend injects a `<style>` block into Grafana's HTML response before sending it to the browser:

```javascript
// In the proxy's proxyRes handler:
if (contentType.includes('text/html') && req.path.startsWith('/d/')) {
  body = body.replace('</head>', `${GRAFANA_HIDE_CSS}</head>`);
}
```

The injected CSS hides:

```css
/* Sidebar navigation */
nav, [class*="sidemenu"], [class*="NavBar"] { display: none !important; }

/* Top header and breadcrumbs */
header, [class*="page-toolbar"], [class*="NavToolbar"] { display: none !important; }

/* Share, star, and other action buttons */
[aria-label="Mark as favorite"],
[aria-label="Share"],
[aria-label="Toggle top search bar"],
[aria-label="Enable kiosk mode"] { display: none !important; }
```

**Result**: Customers see only the panels, time range picker, and refresh button — indistinguishable from a native part of the React app.

---

## Security Model

### What is secured

| Threat | Mitigation |
|--------|-----------|
| **Unauthenticated access** | All `/d/` (dashboard) routes require a valid Express session. No session = HTTP 401. |
| **Cross-tenant data leak** | `X-Grafana-Org-Id` header scopes every request to the user's org. Grafana enforces org-level isolation. Users are only added to their own org. |
| **Direct Grafana access** | Grafana runs on port 3100, not exposed publicly. Only the backend can reach it. In production, firewall rules block direct access. |
| **Auth header spoofing** | Only the backend sends `X-WEBAUTH-USER`. In production, Grafana's `whitelist` config restricts which IPs can send this header. |
| **Public dashboards** | No dashboards are marked as public. All access goes through the authenticated proxy. |
| **Session hijacking** | Sessions use `httpOnly` cookies (not accessible via JavaScript), with `sameSite: lax` protection. |
| **Token verification** | Google JWTs are verified server-side using `google-auth-library`, not on the client. |

### What is NOT publicly accessible

- Grafana's login page (auth proxy mode, not exposed)
- Grafana's admin interface (only accessible via the internal admin proxy on port 3002)
- Any dashboard URL without authentication
- Dashboard data from other organizations

### Why Port 3002 Can Access Grafana But Port 3100 Cannot (Direct Login)

This is one of the most important points to understand in this architecture.

**Port 3100 — Grafana Direct (cannot login via browser)**

Grafana runs on port 3100 with `auth.proxy` enabled. When auth proxy is active, Grafana's behavior changes fundamentally:

- It **ignores** the normal login form. Even if you type `admin` / `admin` correctly, Grafana looks for the `X-WEBAUTH-USER` header on every request. When a browser hits port 3100 directly, there is no reverse proxy injecting that header, so Grafana does not establish a session and redirects back to `/login` in an infinite loop.
- This is **by design** — auth proxy mode means "I trust my reverse proxy to handle authentication; don't let users log in directly."
- This is actually a **security benefit**: even if someone discovers Grafana's internal port, they cannot log in without the proxy.

**Port 3001 — Express Backend (customer-facing proxy)**

This is our Express backend. It serves both the API (`/api/auth/*`) and the Grafana proxy. When an iframe loads `http://localhost:3001/d/acme-infra?kiosk`:

1. Express checks the session cookie (set during Google SSO login)
2. If valid, it injects `X-WEBAUTH-USER: user@email.com` and `X-Grafana-Org-Id: 1`
3. Forwards the request to Grafana on port 3100
4. Grafana sees the trusted header, authenticates the user, serves the dashboard

Without a valid session (e.g., unauthenticated user), Express returns `401` — the request never reaches Grafana.

**Port 3002 — Admin Proxy (demo/maintenance only)**

This is a minimal Express server that proxies ALL requests to Grafana with a hardcoded header:

```javascript
proxyReq.setHeader('X-WEBAUTH-USER', 'admin');
```

Every request through port 3002 tells Grafana "this is the admin user." No session check, no Google SSO — it just always injects the admin identity. That is why:

- You can browse Grafana's full UI (dashboards, orgs, settings) through port 3002
- You can switch orgs, view the admin panel, see all dashboards
- It works because Grafana receives the `X-WEBAUTH-USER: admin` header it expects

**This port must NEVER be exposed in production.** It is equivalent to giving anyone full admin access to Grafana. It exists solely for internal demos and maintenance.

**Summary of the three ports:**

| Port | What it is | Who can access | Auth mechanism |
|------|-----------|----------------|----------------|
| **3100** | Grafana direct | Nobody via browser (auth proxy blocks direct login) | Requires `X-WEBAUTH-USER` header |
| **3001** | Express backend | Customers (after Google SSO login) | Session cookie → proxy injects auth header |
| **3002** | Admin proxy | Internal team only (demo/maintenance) | Always injects `X-WEBAUTH-USER: admin` |

In production, only port 3001 (or its HTTPS equivalent) should be publicly accessible. Ports 3100 and 3002 should be firewalled or removed entirely.

### Production Hardening Checklist

- [ ] Run Grafana behind a private network (VPC/Docker internal network) — no public port mapping
- [ ] Set `whitelist` in `grafana.ini` to restrict auth proxy headers to the backend server's IP only
- [ ] Use HTTPS for all services; set `cookie_secure = true` and `cookie_samesite = strict`
- [ ] Use a persistent session store (Redis, PostgreSQL) instead of in-memory sessions
- [ ] Set `SESSION_SECRET` to a strong random value
- [ ] Remove the admin proxy (port 3002) — it exists only for demo purposes
- [ ] Remove the dev-login endpoint — only Google OAuth should work in production
- [ ] Set `auto_sign_up = false` if you want to pre-provision users rather than auto-create them
- [ ] Configure Grafana's `whitelist` to only accept `X-WEBAUTH-USER` from the backend's IP
- [ ] Use Docker Compose `internal: true` network to prevent direct Grafana access

---

## Grafana Configuration Reference

### grafana.ini

```ini
[auth]
disable_login_form = false        # Allow admin login for maintenance

[auth.proxy]
enabled = true                    # Enable reverse proxy authentication
header_name = X-WEBAUTH-USER     # Header containing the user's email
header_property = email           # Treat header value as email
auto_sign_up = true               # Auto-create users on first access
enable_login_token = true         # Issue session cookie after auth
# whitelist = 10.0.0.5            # PRODUCTION: restrict to backend IP

[security]
allow_embedding = true            # Allow Grafana to load inside iframes
cookie_samesite = none            # Required for cross-origin iframe cookies
cookie_secure = false             # Set to true in production with HTTPS

[users]
auto_assign_org = true            # Auto-assign new users to a default org
auto_assign_org_id = 1            # Default org for new users
auto_assign_org_role = Viewer     # New users get Viewer role
```

### docker-compose.yml Environment Variables

```yaml
environment:
  - GF_SECURITY_ADMIN_PASSWORD=${GRAFANA_ADMIN_PASSWORD}
  - GF_SERVER_ROOT_URL=http://localhost:3001/   # Must point to the proxy
  - GF_SERVER_SERVE_FROM_SUB_PATH=false
  - GF_USERS_ALLOW_ORG_CREATE=true
```

`GF_SERVER_ROOT_URL` must point to the backend proxy (port 3001), not Grafana's own port. This ensures all internal URLs Grafana generates (for assets, API calls, redirects) route through the authenticated proxy.

---

## Proxy Implementation Details

### Request Flow Through the Backend

```
Browser iframe request
  → http://localhost:3001/d/acme-infra?kiosk
    → Express session middleware (reads connect.sid cookie)
      → Auth check: session.user exists?
        → NO: return 401 "Not authenticated"
        → YES: ensureUserInOrg(email, orgId) via Grafana Admin API
          → createProxyMiddleware forwards to http://localhost:3100/d/acme-infra?kiosk
            with headers: X-WEBAUTH-USER, X-Grafana-Org-Id
              → Grafana serves dashboard HTML
                → proxyRes handler injects CSS to hide UI chrome
                  → Response sent to browser
```

### How Static Assets Are Handled

When Grafana serves a dashboard page, the HTML references JavaScript, CSS, and font files at relative paths like `public/build/app.js`. These requests also flow through the proxy:

1. Browser loads `/d/acme-infra?kiosk` — gets HTML from Grafana via proxy
2. HTML references `public/build/app.xxxxx.js` (relative path)
3. Browser resolves to `http://localhost:3001/public/build/app.xxxxx.js`
4. Request hits the Express proxy, which forwards to Grafana with auth headers
5. Grafana serves the static file

Because the iframe and the proxy share the same origin (`localhost:3001`), the session cookie is sent with every request — including static assets.

### CSS Injection for Clean Embedding

The proxy intercepts HTML responses for dashboard pages (`/d/*`) and injects a `<style>` block before `</head>`. Non-HTML responses (JavaScript, CSS, JSON API calls) are piped through unchanged for performance.

```javascript
proxyRes: (proxyRes, req, res) => {
  const contentType = proxyRes.headers['content-type'] || '';
  if (contentType.includes('text/html') && req.path.startsWith('/d/')) {
    // Collect HTML, inject CSS, send modified response
    let body = '';
    proxyRes.on('data', (chunk) => { body += chunk.toString(); });
    proxyRes.on('end', () => {
      body = body.replace('</head>', `${GRAFANA_HIDE_CSS}</head>`);
      res.end(body);
    });
  } else {
    // Pipe non-HTML responses directly
    proxyRes.pipe(res);
  }
}
```

---

## Provisioning Grafana (Setup Script)

The `scripts/setup-grafana.mjs` script provisions Grafana via its Admin HTTP API using Basic Auth (`admin:password`). It is idempotent — safe to run multiple times.

### What It Creates

1. **Renames Org 1** from "Main Org." to "Acme Corp"
2. **Creates Org 3** "Globex Inc"
3. **Creates a TestData datasource** in each org (Grafana's built-in synthetic data generator)
4. **Creates dashboards** with explicit UIDs:
   - `acme-infra` in Org 1: CPU Usage + Memory Usage panels
   - `globex-infra` in Org 3: Stock Prices, Currency Exchange, Trading Volume, Crypto Prices

### Key API Endpoints Used

| Endpoint | Purpose |
|----------|---------|
| `PUT /api/orgs/1` | Rename default org |
| `POST /api/orgs` | Create new org |
| `POST /api/user/using/:orgId` | Switch admin's active org |
| `POST /api/datasources` | Create TestData datasource |
| `POST /api/dashboards/db` | Create/update dashboard |

Dashboard UIDs are set explicitly so the frontend can construct iframe URLs deterministically.

---

## Running the PoC

### Prerequisites

- Node.js 18+
- Docker and Docker Compose
- Google OAuth 2.0 Client ID (with `http://localhost:5173` in Authorized JavaScript Origins)

### Quick Start

```bash
# 1. Configure environment
cp .env.example .env
# Edit .env: set GOOGLE_CLIENT_ID and VITE_GOOGLE_CLIENT_ID

# 2. Start Grafana
docker compose up -d

# 3. Install dependencies
npm run install:all

# 4. Provision orgs and dashboards
npm run setup

# 5. Start the app
npm run dev
```

### URLs

| URL | Purpose |
|-----|---------|
| http://localhost:5173 | React app (customer-facing) |
| http://localhost:3001 | Express backend + Grafana proxy |
| http://localhost:3002 | Grafana admin UI (demo/maintenance only) |
| http://localhost:3100 | Grafana direct (not publicly accessible) |

---

## Adapting for Production

### Replace Dev Auth with Real Google SSO

1. Get a Google OAuth Client ID for your production domain
2. Add your production URL to Authorized JavaScript Origins
3. Remove the `POST /api/auth/dev-login` endpoint
4. The `POST /api/auth/google` endpoint handles real Google OAuth out of the box

### Replace In-Memory Sessions with Redis

```javascript
import RedisStore from 'connect-redis';
import { createClient } from 'redis';

const redisClient = createClient({ url: process.env.REDIS_URL });
await redisClient.connect();

app.use(session({
  store: new RedisStore({ client: redisClient }),
  secret: process.env.SESSION_SECRET,
  // ... rest of config
}));
```

### Replace Email-to-Org Map with Database

Instead of the hardcoded `EMAIL_ORG_MAP` object, query your user/tenant database:

```javascript
async function getOrgForEmail(email) {
  const tenant = await db.tenants.findByUserEmail(email);
  return tenant.grafanaOrgId;
}
```

### Docker Networking for Production

```yaml
services:
  grafana:
    # No public port mapping — only accessible within Docker network
    expose:
      - "3000"
    networks:
      - internal

  backend:
    ports:
      - "3001:3001"
    networks:
      - internal
      - public
    environment:
      - GRAFANA_URL=http://grafana:3000  # Docker DNS

networks:
  internal:
    internal: true    # No external access
  public:
```

This ensures Grafana cannot be reached from outside Docker. Only the backend, which is on both networks, can proxy requests to it.

---

## Summary

| Concern | Solution |
|---------|----------|
| Authentication | Google SSO in React → backend verifies JWT → session → proxy injects `X-WEBAUTH-USER` |
| Multi-tenancy | Grafana Organizations + `X-Grafana-Org-Id` header per request |
| Authorization | Express session guard blocks all unauthenticated requests before they reach Grafana |
| Clean embedding | `?kiosk` mode + CSS injection via proxy removes all Grafana navigation |
| No public dashboards | Grafana not exposed publicly; all access through authenticated proxy |
| SSO integration | Auth Proxy feature lets the backend handle all auth; Grafana never shows its login page |
| Grafana license | Everything uses **Grafana OSS** (free, open source) — no Enterprise features required |

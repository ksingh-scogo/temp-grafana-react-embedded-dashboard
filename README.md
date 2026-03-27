# Grafana OSS Embedded in React with Google SSO

A proof-of-concept demonstrating that **Grafana OSS (open source, self-hosted) can be securely embedded in a React application with Google SSO authentication and multi-tenant isolation**.

## Architecture

```
React Frontend (5173) ──> Express Backend (3001) ──> Grafana Docker (3000)
                            |                          |
                            ├─ Google JWT verify       ├─ Auth Proxy enabled
                            ├─ Session management      ├─ allow_embedding = true
                            └─ Proxy with headers:     ├─ TestData datasource
                               X-WEBAUTH-USER          └─ 2 orgs, 2 dashboards
                               X-Grafana-Org-Id
```

**How it works:**
1. User signs in with Google in the React app
2. Backend verifies the Google JWT and creates a session
3. React embeds Grafana via an iframe pointing to the backend proxy (NOT directly to Grafana)
4. Backend checks the session, then proxies to Grafana with `X-WEBAUTH-USER` (email) and `X-Grafana-Org-Id` headers
5. Grafana trusts the proxy, auto-creates the user, and scopes them to their organization
6. **No session = HTTP 401 = no dashboard visible** -- unauthenticated users see nothing

## Prerequisites

- **Node.js 18+**
- **Docker** and **Docker Compose**
- A **Google Cloud project** with OAuth 2.0 credentials (see setup below)

## Step 1: Google Cloud OAuth Setup

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project (or select an existing one)
3. Navigate to **APIs & Services > OAuth consent screen**
   - Choose **External** user type
   - Fill in the app name (e.g., "Grafana Dashboard Viewer")
   - Add your email as a test user
   - Save
4. Navigate to **APIs & Services > Credentials**
5. Click **Create Credentials > OAuth 2.0 Client ID**
   - Application type: **Web application**
   - Name: "Grafana Embed PoC"
   - **Authorized JavaScript origins**: add `http://localhost:5173`
   - Click **Create**
6. Copy the **Client ID** (you'll need it in the next step)

## Step 2: Configure Environment

```bash
cp .env.example .env
```

Edit `.env` and fill in your values:

```env
GOOGLE_CLIENT_ID=your-client-id-here.apps.googleusercontent.com
VITE_GOOGLE_CLIENT_ID=your-client-id-here.apps.googleusercontent.com
SESSION_SECRET=any-random-string-here
GRAFANA_ADMIN_PASSWORD=admin
```

Both `GOOGLE_CLIENT_ID` and `VITE_GOOGLE_CLIENT_ID` should have the same value. The `VITE_` prefix is required for the frontend (Vite exposes only `VITE_`-prefixed variables to the browser).

## Step 3: Start Grafana

```bash
docker compose up -d
```

Wait a few seconds for Grafana to start, then verify:

```bash
curl http://localhost:3000/api/health
```

## Step 4: Install Dependencies

```bash
npm run install:all
```

## Step 5: Provision Grafana

This creates 2 organizations with different dashboards:

```bash
npm run setup
```

You should see:
```
Setting up Grafana for the PoC...
Grafana is ready
Renamed Org 1 to "Acme Corp"
Org 1 (Acme Corp) dashboard created
Created Org "Globex Inc" (id: 2)
Org 2 (Globex Inc) dashboard created
Setup complete!
```

## Step 6: Run the Application

```bash
npm run dev
```

This starts both the Express backend (port 3001) and React frontend (port 5173).

Open **http://localhost:5173** in your browser.

## Multi-Tenant Configuration

By default, all users are assigned to **Org 1 (Acme Corp)**. To map specific users to Org 2:

Edit `backend/src/server.mjs` and update the `EMAIL_ORG_MAP`:

```javascript
const EMAIL_ORG_MAP = {
  'alice@example.com': 2,    // Alice sees Globex dashboards
  '@globex.com': 2,          // All @globex.com emails see Globex dashboards
};
```

You can also use the **Org Switcher** dropdown in the UI header to switch between organizations at runtime (for demo purposes).

## Verification Checklist

1. **Unauthenticated access blocked**: Open `http://localhost:3001/grafana/d/acme-infra` in an incognito window -- you should get a 401 error, not a dashboard
2. **Google SSO works**: Click "Sign in with Google" on the login page -- after signing in, the dashboard loads automatically
3. **Multi-tenant isolation**: Switch orgs using the dropdown -- each org shows different dashboard panels
4. **Session persistence**: Refresh the page -- you should still be logged in (session cookie)
5. **Logout works**: Click "Logout" -- the dashboard disappears and you're back at the login page

## Key Grafana Features Used

| Feature | Purpose |
|---------|---------|
| `auth.proxy` | Lets the backend handle authentication; Grafana trusts the proxy's headers |
| `X-WEBAUTH-USER` | Header containing the user's email; Grafana auto-creates users |
| `X-Grafana-Org-Id` | Header that scopes requests to a specific organization |
| `allow_embedding` | Removes X-Frame-Options header so Grafana can load in an iframe |
| `auto_sign_up` | Automatically creates Grafana user accounts on first proxy-authenticated request |
| `kiosk=tv` mode | Hides Grafana's navigation chrome for clean embedding |

## Troubleshooting

**"Google login failed" or popup closes immediately:**
- Verify `VITE_GOOGLE_CLIENT_ID` in `.env` matches your Google Cloud credential
- Ensure `http://localhost:5173` is listed in Authorized JavaScript Origins
- Check browser console for detailed error messages

**iframe shows blank/error:**
- Check that Grafana is running: `docker compose ps`
- Check backend logs for session/proxy errors
- In DevTools Network tab, verify requests to `localhost:3001/grafana/*` return 200

**Dashboard shows "No data":**
- Run `npm run setup` again to re-provision dashboards
- Verify dashboards exist: visit `http://localhost:3000` and login as `admin/admin`

## Project Structure

```
grafana-react-embedded-dashboard/
├── README.md
├── package.json              # Root scripts (dev, setup, docker)
├── .env.example              # Environment template
├── docker-compose.yml        # Grafana container
├── grafana/
│   └── grafana.ini           # Auth proxy + embedding config
├── scripts/
│   └── setup-grafana.mjs     # Provisions orgs, datasources, dashboards
├── backend/
│   ├── package.json
│   └── src/
│       └── server.mjs        # Express: Google auth + Grafana proxy
└── frontend/
    ├── package.json
    ├── index.html
    ├── vite.config.js
    └── src/
        ├── main.jsx
        ├── App.jsx
        ├── components/
        │   ├── Login.jsx
        │   └── DashboardView.jsx
        └── context/
            └── AuthContext.jsx
```

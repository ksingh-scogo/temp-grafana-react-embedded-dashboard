import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import DashboardView from './DashboardView';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: '\u2B50' },
  { id: 'tickets', label: 'Tickets', icon: '\uD83C\uDFAB' },
  { id: 'chats', label: 'Chats', icon: '\uD83D\uDCAC' },
  { id: 'settings', label: 'Settings', icon: '\u2699\uFE0F' },
];

function PlaceholderPage({ title }) {
  return (
    <div style={styles.placeholder}>
      <div style={styles.placeholderCard}>
        <h2 style={styles.placeholderTitle}>This is {title} Panel</h2>
        <p style={styles.placeholderText}>
          This section would contain your {title.toLowerCase()} functionality.
          Only the Dashboard tab renders the embedded Grafana dashboards.
        </p>
      </div>
    </div>
  );
}

export default function AppLayout() {
  const { user, logout, switchOrg } = useAuth();
  const [activeNav, setActiveNav] = useState('dashboard');
  const [iframeKey, setIframeKey] = useState(0);

  const handleSwitchOrg = async (orgId) => {
    await switchOrg(orgId);
    setIframeKey((k) => k + 1);
  };

  return (
    <div style={styles.container}>
      {/* Top header */}
      <header style={styles.header}>
        <div style={styles.headerLeft}>
          <h1 style={styles.logo}>MyApp</h1>
        </div>
        <div style={styles.headerRight}>
          {user.picture && <img src={user.picture} alt="" style={styles.avatar} />}
          <span style={styles.userName}>{user.name || user.email}</span>
          <span style={styles.orgBadge}>{user.orgName}</span>
          <div style={styles.orgSwitcher}>
            <select
              value={user.orgId}
              onChange={(e) => handleSwitchOrg(Number(e.target.value))}
              style={styles.select}
            >
              <option value={1}>Acme Corp</option>
              <option value={3}>Globex Inc</option>
            </select>
          </div>
          <button onClick={logout} style={styles.logoutBtn}>Logout</button>
        </div>
      </header>

      <div style={styles.body}>
        {/* Sidebar */}
        <nav style={styles.sidebar}>
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              onClick={() => setActiveNav(item.id)}
              style={{
                ...styles.navItem,
                ...(activeNav === item.id ? styles.navItemActive : {}),
              }}
            >
              <span style={styles.navIcon}>{item.icon}</span>
              <span style={styles.navLabel}>{item.label}</span>
            </button>
          ))}
        </nav>

        {/* Main content */}
        <main style={styles.main}>
          {activeNav === 'dashboard' ? (
            <DashboardView iframeKey={iframeKey} />
          ) : (
            <PlaceholderPage title={NAV_ITEMS.find((n) => n.id === activeNav)?.label} />
          )}
        </main>
      </div>
    </div>
  );
}

const styles = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    height: '100vh',
    background: '#0f1117',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 20px',
    height: 48,
    background: '#1a1a2e',
    borderBottom: '1px solid #2a2a3e',
    flexShrink: 0,
  },
  headerLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
  },
  logo: {
    fontSize: 16,
    fontWeight: 700,
    color: '#fff',
    letterSpacing: '0.5px',
  },
  headerRight: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 26,
    height: 26,
    borderRadius: '50%',
  },
  userName: {
    fontSize: 13,
    color: '#aaa',
  },
  orgBadge: {
    background: '#e94560',
    color: '#fff',
    padding: '3px 8px',
    borderRadius: 4,
    fontSize: 11,
    fontWeight: 600,
  },
  orgSwitcher: {
    display: 'flex',
    alignItems: 'center',
  },
  select: {
    padding: '3px 6px',
    borderRadius: 4,
    border: '1px solid #444',
    background: '#16213e',
    color: '#fff',
    fontSize: 11,
    cursor: 'pointer',
  },
  logoutBtn: {
    padding: '4px 12px',
    borderRadius: 4,
    border: '1px solid #e94560',
    background: 'transparent',
    color: '#e94560',
    fontSize: 11,
    cursor: 'pointer',
    fontWeight: 600,
  },
  body: {
    display: 'flex',
    flex: 1,
    overflow: 'hidden',
  },
  sidebar: {
    width: 200,
    background: '#16182a',
    borderRight: '1px solid #2a2a3e',
    display: 'flex',
    flexDirection: 'column',
    padding: '12px 0',
    flexShrink: 0,
  },
  navItem: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '10px 20px',
    border: 'none',
    background: 'transparent',
    color: '#888',
    fontSize: 14,
    cursor: 'pointer',
    textAlign: 'left',
    transition: 'all 0.15s',
    borderLeft: '3px solid transparent',
  },
  navItemActive: {
    color: '#fff',
    background: '#1e2140',
    borderLeftColor: '#e94560',
  },
  navIcon: {
    fontSize: 16,
    width: 20,
    textAlign: 'center',
  },
  navLabel: {
    fontSize: 14,
  },
  main: {
    flex: 1,
    overflow: 'hidden',
  },
  placeholder: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    height: '100%',
    background: '#0f1117',
  },
  placeholderCard: {
    textAlign: 'center',
    padding: '60px 40px',
    background: '#16182a',
    borderRadius: 12,
    border: '1px solid #2a2a3e',
    maxWidth: 500,
  },
  placeholderTitle: {
    fontSize: 24,
    fontWeight: 600,
    color: '#fff',
    marginBottom: 12,
  },
  placeholderText: {
    fontSize: 14,
    color: '#666',
    lineHeight: 1.6,
  },
};

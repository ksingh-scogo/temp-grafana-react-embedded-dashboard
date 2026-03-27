import { useState } from 'react';
import { GoogleLogin } from '@react-oauth/google';
import { useAuth } from '../context/AuthContext';

const ORGS = [
  { id: 1, name: 'Acme Corp', description: 'CPU & Memory dashboards' },
  { id: 3, name: 'Globex Inc', description: 'Stocks & Currency dashboards' },
];

export default function Login() {
  const { login, devLogin } = useAuth();
  const [devEmail, setDevEmail] = useState('karan@scogo.in');
  const [devName, setDevName] = useState('Karan Singh');
  const [selectedOrg, setSelectedOrg] = useState(1);
  const [error, setError] = useState(null);

  const handleDevLogin = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      await devLogin(devEmail, devName, selectedOrg);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div style={styles.container}>
      <div style={styles.card}>
        <h1 style={styles.title}>Grafana Dashboard Viewer</h1>
        <p style={styles.subtitle}>
          Sign in to view your organization's dashboards.
        </p>

        {/* Google OAuth Login */}
        <div style={styles.section}>
          <p style={styles.sectionLabel}>Production Login</p>
          <div style={styles.buttonWrap}>
            <GoogleLogin
              onSuccess={(response) => login(response.credential)}
              onError={() => setError('Google login failed')}
              size="large"
              theme="outline"
              text="signin_with"
            />
          </div>
        </div>

        <div style={styles.divider}>
          <span style={styles.dividerText}>OR</span>
        </div>

        {/* Dev Mock Login */}
        <div style={styles.section}>
          <p style={styles.sectionLabel}>Dev Login (simulates Google SSO)</p>
          <form onSubmit={handleDevLogin} style={styles.form}>
            <input
              type="text"
              value={devName}
              onChange={(e) => setDevName(e.target.value)}
              placeholder="Name"
              style={styles.input}
            />
            <input
              type="email"
              value={devEmail}
              onChange={(e) => setDevEmail(e.target.value)}
              placeholder="Email"
              style={styles.input}
              required
            />

            {/* Org selector */}
            <p style={styles.orgLabel}>Select Organization</p>
            <div style={styles.orgGrid}>
              {ORGS.map((org) => (
                <button
                  key={org.id}
                  type="button"
                  onClick={() => setSelectedOrg(org.id)}
                  style={{
                    ...styles.orgCard,
                    ...(selectedOrg === org.id ? styles.orgCardActive : {}),
                  }}
                >
                  <span style={styles.orgName}>{org.name}</span>
                  <span style={styles.orgDesc}>{org.description}</span>
                </button>
              ))}
            </div>

            <button type="submit" style={styles.devLoginBtn}>
              Sign In as {ORGS.find((o) => o.id === selectedOrg)?.name} User
            </button>
          </form>
        </div>

        {error && <p style={styles.error}>{error}</p>}

        <p style={styles.hint}>
          Without authentication, dashboards are not accessible.
        </p>
      </div>
    </div>
  );
}

const styles = {
  container: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: '100vh',
    background: 'linear-gradient(135deg, #1a1a2e 0%, #16213e 50%, #0f3460 100%)',
  },
  card: {
    background: '#fff',
    borderRadius: 12,
    padding: '48px 40px',
    maxWidth: 420,
    width: '100%',
    textAlign: 'center',
    boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
  },
  title: {
    fontSize: 24,
    fontWeight: 700,
    marginBottom: 12,
    color: '#1a1a2e',
  },
  subtitle: {
    fontSize: 14,
    color: '#666',
    marginBottom: 24,
    lineHeight: 1.5,
  },
  section: {
    marginBottom: 16,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: 600,
    color: '#999',
    textTransform: 'uppercase',
    letterSpacing: '0.5px',
    marginBottom: 12,
  },
  buttonWrap: {
    display: 'flex',
    justifyContent: 'center',
  },
  divider: {
    display: 'flex',
    alignItems: 'center',
    margin: '20px 0',
  },
  dividerText: {
    flex: 1,
    textAlign: 'center',
    fontSize: 12,
    color: '#ccc',
    borderBottom: '1px solid #eee',
    lineHeight: '0.1em',
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
  input: {
    padding: '10px 12px',
    borderRadius: 6,
    border: '1px solid #ddd',
    fontSize: 14,
    outline: 'none',
  },
  orgLabel: {
    fontSize: 11,
    fontWeight: 600,
    color: '#999',
    textTransform: 'uppercase',
    letterSpacing: '0.5px',
    marginBottom: 4,
    marginTop: 4,
    textAlign: 'left',
  },
  orgGrid: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: 10,
  },
  orgCard: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 4,
    padding: '12px 8px',
    borderRadius: 8,
    border: '2px solid #e0e0e0',
    background: '#fafafa',
    cursor: 'pointer',
    transition: 'all 0.15s',
  },
  orgCardActive: {
    borderColor: '#1a1a2e',
    background: '#f0f0ff',
  },
  orgName: {
    fontSize: 14,
    fontWeight: 700,
    color: '#1a1a2e',
  },
  orgDesc: {
    fontSize: 11,
    color: '#888',
  },
  devLoginBtn: {
    padding: '10px 16px',
    borderRadius: 6,
    border: 'none',
    background: '#1a1a2e',
    color: '#fff',
    fontSize: 14,
    fontWeight: 600,
    cursor: 'pointer',
    marginTop: 4,
  },
  error: {
    color: '#e94560',
    fontSize: 13,
    marginTop: 12,
  },
  hint: {
    fontSize: 12,
    color: '#999',
    fontStyle: 'italic',
    marginTop: 20,
  },
};

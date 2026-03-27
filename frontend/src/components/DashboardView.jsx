import { useAuth } from '../context/AuthContext';

export default function DashboardView({ iframeKey }) {
  const { user } = useAuth();
  const dashboardUrl = `http://localhost:3001/d/${user.dashboardUid}?orgId=${user.orgId}&kiosk`;

  return (
    <iframe
      key={iframeKey}
      src={dashboardUrl}
      style={{ width: '100%', height: '100%', border: 'none' }}
      title="Grafana Dashboard"
    />
  );
}

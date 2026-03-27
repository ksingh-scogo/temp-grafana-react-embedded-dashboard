import { config } from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: join(__dirname, '..', '.env') });

const GRAFANA_URL = 'http://localhost:3100';
const ADMIN_PASSWORD = process.env.GRAFANA_ADMIN_PASSWORD || 'admin';
const BASIC_AUTH = Buffer.from(`admin:${ADMIN_PASSWORD}`).toString('base64');

const HEADERS = {
  'Content-Type': 'application/json',
  'Authorization': `Basic ${BASIC_AUTH}`,
};

async function grafanaFetch(path, options = {}) {
  const res = await fetch(`${GRAFANA_URL}${path}`, {
    headers: HEADERS,
    ...options,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

async function waitForGrafana(maxAttempts = 30) {
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const res = await fetch(`${GRAFANA_URL}/api/health`);
      if (res.ok) {
        console.log('✓ Grafana is ready');
        return;
      }
    } catch {
      // not ready yet
    }
    process.stdout.write(`  Waiting for Grafana... (${i + 1}/${maxAttempts})\r`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('Grafana did not become ready within 30 seconds');
}

async function setupOrg(orgId, orgName) {
  if (orgId === 1) {
    await grafanaFetch('/api/orgs/1', {
      method: 'PUT',
      body: JSON.stringify({ name: orgName }),
    });
    console.log(`✓ Renamed Org 1 to "${orgName}"`);
    return 1;
  }

  // Check if org already exists
  const existing = await grafanaFetch(`/api/orgs?query=${encodeURIComponent(orgName)}`);
  if (existing.data?.length > 0) {
    console.log(`✓ Org "${orgName}" already exists (id: ${existing.data[0].id})`);
    return existing.data[0].id;
  }

  const res = await grafanaFetch('/api/orgs', {
    method: 'POST',
    body: JSON.stringify({ name: orgName }),
  });
  console.log(`✓ Created Org "${orgName}" (id: ${res.data.orgId})`);
  return res.data.orgId;
}

async function switchAdminToOrg(orgId) {
  await grafanaFetch(`/api/user/using/${orgId}`, { method: 'POST' });
}

async function ensureTestDataSource() {
  const existing = await grafanaFetch('/api/datasources');
  const found = existing.data?.find((ds) => ds.name === 'TestData' || ds.type.includes('testdata'));
  if (found) {
    return found.uid;
  }

  const res = await grafanaFetch('/api/datasources', {
    method: 'POST',
    body: JSON.stringify({
      name: 'TestData',
      type: 'grafana-testdata-datasource',
      access: 'proxy',
      isDefault: true,
    }),
  });
  return res.data.datasource.uid;
}

function makeDashboard(uid, title, panels) {
  return {
    dashboard: {
      uid,
      id: null,
      title,
      panels,
      time: { from: 'now-1h', to: 'now' },
      refresh: '10s',
      schemaVersion: 16,
    },
    overwrite: true,
  };
}

function makePanel(id, title, dsUid, aliases, gridX) {
  return {
    id,
    title,
    type: 'timeseries',
    gridPos: { h: 12, w: 12, x: gridX, y: 0 },
    datasource: { type: 'grafana-testdata-datasource', uid: dsUid },
    targets: aliases.map((alias, i) => ({
      refId: String.fromCharCode(65 + i),
      scenarioId: 'random_walk',
      alias,
    })),
    fieldConfig: {
      defaults: {
        custom: {
          lineWidth: 2,
          fillOpacity: 15,
          pointSize: 5,
          spanNulls: false,
        },
      },
      overrides: [],
    },
  };
}

// --- Main ---
async function main() {
  console.log('Setting up Grafana for the PoC...\n');

  await waitForGrafana();

  // Org 1: Acme Corp
  await setupOrg(1, 'Acme Corp');
  await switchAdminToOrg(1);
  const ds1Uid = await ensureTestDataSource();
  await grafanaFetch('/api/dashboards/db', {
    method: 'POST',
    body: JSON.stringify(
      makeDashboard('acme-infra', 'Acme Corp - Infrastructure', [
        makePanel(1, 'CPU Usage', ds1Uid, ['cpu-core-1', 'cpu-core-2'], 0),
        makePanel(2, 'Memory Usage', ds1Uid, ['heap', 'stack'], 12),
      ])
    ),
  });
  console.log('✓ Org 1 (Acme Corp) dashboard created');

  // Org 2: Globex Inc
  const org2Id = await setupOrg(2, 'Globex Inc');
  await switchAdminToOrg(org2Id);
  const ds2Uid = await ensureTestDataSource();
  await grafanaFetch('/api/dashboards/db', {
    method: 'POST',
    body: JSON.stringify(
      makeDashboard('globex-infra', 'Globex Inc - Markets & Finance', [
        {
          id: 1, title: 'Stock Prices (USD)', type: 'timeseries',
          gridPos: { h: 10, w: 12, x: 0, y: 0 },
          datasource: { type: 'grafana-testdata-datasource', uid: ds2Uid },
          targets: [
            { refId: 'A', scenarioId: 'random_walk', alias: 'AAPL', seriesCount: 1, startValue: 185 },
            { refId: 'B', scenarioId: 'random_walk', alias: 'GOOGL', seriesCount: 1, startValue: 142 },
            { refId: 'C', scenarioId: 'random_walk', alias: 'MSFT', seriesCount: 1, startValue: 415 },
          ],
          fieldConfig: {
            defaults: {
              unit: 'currencyUSD',
              custom: { lineWidth: 2, fillOpacity: 8, pointSize: 4, spanNulls: false,
                gradientMode: 'scheme', lineInterpolation: 'smooth' },
              color: { mode: 'palette-classic' },
              decimals: 2,
            },
            overrides: [],
          },
        },
        {
          id: 2, title: 'Currency Exchange Rates', type: 'timeseries',
          gridPos: { h: 10, w: 12, x: 12, y: 0 },
          datasource: { type: 'grafana-testdata-datasource', uid: ds2Uid },
          targets: [
            { refId: 'A', scenarioId: 'random_walk', alias: 'EUR/USD', seriesCount: 1, startValue: 1.08 },
            { refId: 'B', scenarioId: 'random_walk', alias: 'GBP/USD', seriesCount: 1, startValue: 1.27 },
            { refId: 'C', scenarioId: 'random_walk', alias: 'USD/JPY', seriesCount: 1, startValue: 151.5 },
          ],
          fieldConfig: {
            defaults: {
              custom: { lineWidth: 2, fillOpacity: 5, pointSize: 3, spanNulls: false,
                gradientMode: 'scheme', lineInterpolation: 'smooth' },
              color: { mode: 'palette-classic' },
              decimals: 4,
            },
            overrides: [],
          },
        },
        {
          id: 3, title: 'Trading Volume (thousands)', type: 'barchart',
          gridPos: { h: 8, w: 12, x: 0, y: 10 },
          datasource: { type: 'grafana-testdata-datasource', uid: ds2Uid },
          targets: [
            { refId: 'A', scenarioId: 'random_walk', alias: 'AAPL Vol', seriesCount: 1, startValue: 45 },
            { refId: 'B', scenarioId: 'random_walk', alias: 'GOOGL Vol', seriesCount: 1, startValue: 28 },
            { refId: 'C', scenarioId: 'random_walk', alias: 'MSFT Vol', seriesCount: 1, startValue: 32 },
          ],
          fieldConfig: {
            defaults: {
              unit: 'short',
              custom: { fillOpacity: 80, gradientMode: 'scheme' },
              color: { mode: 'palette-classic' },
            },
            overrides: [],
          },
        },
        {
          id: 4, title: 'Crypto Prices (USD)', type: 'timeseries',
          gridPos: { h: 8, w: 12, x: 12, y: 10 },
          datasource: { type: 'grafana-testdata-datasource', uid: ds2Uid },
          targets: [
            { refId: 'A', scenarioId: 'random_walk', alias: 'BTC', seriesCount: 1, startValue: 67500 },
            { refId: 'B', scenarioId: 'random_walk', alias: 'ETH', seriesCount: 1, startValue: 3450 },
          ],
          fieldConfig: {
            defaults: {
              unit: 'currencyUSD',
              custom: { lineWidth: 2, fillOpacity: 12, pointSize: 4, spanNulls: false,
                gradientMode: 'scheme', lineInterpolation: 'smooth' },
              color: { mode: 'palette-classic' },
              decimals: 0,
            },
            overrides: [],
          },
        },
      ])
    ),
  });
  console.log('✓ Org 2 (Globex Inc) dashboard created');

  // Switch admin back to Org 1
  await switchAdminToOrg(1);

  console.log('\n🎉 Setup complete! Grafana is ready with 2 orgs and 2 dashboards.');
  console.log('   - Acme Corp dashboard UID: acme-infra');
  console.log('   - Globex Inc dashboard UID: globex-infra');
}

main().catch((err) => {
  console.error('Setup failed:', err.message);
  process.exit(1);
});

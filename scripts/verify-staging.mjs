/**
 * Post-Deploy Cloud Staging Smoke Verification for Inquire-X
 *
 * Usage:
 *   API_URL=https://inquire-x-api.onrender.com WEB_URL=https://inquire-x.vercel.app node scripts/verify-staging.mjs
 */
import assert from 'node:assert/strict';

const API_URL = (process.env.API_URL || 'http://127.0.0.1:4000').replace(/\/+$/, '');
const WEB_URL = (process.env.WEB_URL || 'http://localhost:3000').replace(/\/+$/, '');

async function main() {
  console.log(`Verifying Inquire-X deployment:\n  API_URL = ${API_URL}\n  WEB_URL = ${WEB_URL}\n`);

  // 1. API Liveness & Database Readiness
  const liveRes = await fetch(`${API_URL}/health/live`);
  assert.equal(liveRes.status, 200, `Expected /health/live 200, got ${liveRes.status}`);
  console.log('[PASS] GET /health/live -> 200');

  const readyRes = await fetch(`${API_URL}/health/ready`);
  assert.equal(readyRes.status, 200, `Expected /health/ready 200, got ${readyRes.status}`);
  const readyJson = await readyRes.json();
  assert.equal(readyJson.database, 'connected', `Unexpected ready payload: ${JSON.stringify(readyJson)}`);
  console.log('[PASS] GET /health/ready -> 200 (database=connected)');

  // 2. Cross-Origin CORS & Helmet CORP Headers
  const corsRes = await fetch(`${API_URL}/api/v1/auth/me`, {
    method: 'GET',
    headers: { Origin: WEB_URL },
  });
  assert.equal(corsRes.headers.get('access-control-allow-origin'), WEB_URL, 'CORS Allow-Origin must match WEB_URL');
  assert.equal(corsRes.headers.get('access-control-allow-credentials'), 'true', 'CORS Allow-Credentials must be true');
  assert.equal(corsRes.headers.get('cross-origin-resource-policy'), 'cross-origin', 'Helmet CORP must allow cross-origin media');
  assert.equal(corsRes.status, 401, 'Unauthenticated /auth/me must return 401');
  console.log('[PASS] CORS, Credentials, Helmet CORP=cross-origin, and unauthenticated /auth/me=401');

  // 3. Frontend Reachability & Security Headers
  const webRes = await fetch(`${WEB_URL}/`);
  assert.equal(webRes.status, 200, `Expected frontend / 200, got ${webRes.status}`);
  const portalRes = await fetch(`${WEB_URL}/portal`);
  assert.equal(portalRes.status, 200, `Expected frontend /portal 200, got ${portalRes.status}`);
  console.log('[PASS] Frontend / and /portal -> 200');

  // 4. Unauthenticated RBAC & Private Endpoint Lockout
  const adminRes = await fetch(`${API_URL}/api/v1/admin/knowledge-base`, {
    headers: { Origin: WEB_URL },
  });
  assert.equal(adminRes.status, 401, `Unauthenticated admin KB must return 401, got ${adminRes.status}`);
  console.log('[PASS] Unauthenticated /api/v1/admin/knowledge-base -> 401');

  console.log('\n=== STAGING SMOKE VERIFICATION PASSED ===');
}

main().catch((err) => {
  console.error('\n[FAIL] STAGING SMOKE VERIFICATION FAILED:', err.message || err);
  process.exit(1);
});

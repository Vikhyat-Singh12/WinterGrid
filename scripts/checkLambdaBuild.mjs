import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
writeFileSync(
  'dist/backend/package.json',
  JSON.stringify({ name: 'wintergrid-handlers', version: '1.0.0', type: 'commonjs', private: true }),
)
Object.assign(process.env, {
  APP_MODE: 'aws',
  ROUTE_PROVIDER: 'osrm',
  FORECAST_PROVIDER: 'open-meteo',
  ENABLE_SCHEDULER: 'false',
})
const require = createRequire(import.meta.url)
const api = require('../dist/backend/api.js'),
  refresh = require('../dist/backend/refresh.js')
const event = {
  headers: { authorization: 'Demo traveller' },
  rawPath: '/api/v1/health',
  requestContext: { http: { method: 'GET' } },
}
assert.equal((await api.handler(event)).statusCode, 200)
assert.deepEqual(
  await api.handler({
    headers: {},
    rawPath: '/api/v1/plans',
    requestContext: { http: { method: 'OPTIONS' } },
  }),
  { statusCode: 204, body: '' },
)
for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
  const result = await api.handler({
    headers: {},
    rawPath: '/api/v1/plans',
    requestContext: { http: { method } },
  })
  assert.equal(result.statusCode, 401)
}
assert.equal((await api.handler({ ...event, rawPath: '/api/v1/me' })).statusCode, 401)
await assert.rejects(refresh.handler(), /disabled/)
console.log('Packaged handlers passed health, demo denial and scheduler-off checks')

import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const dir = mkdtempSync(join(tmpdir(), 'wintergrid-test-'))
try {
  const child = spawnSync(
    process.execPath,
    ['node_modules/@playwright/test/cli.js', 'test', ...process.argv.slice(2)],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        VERIFY_NETWORK: '1',
        WG_ISOLATED_TEST: '1',
        WG_LOCAL_FILE: join(dir, 'test.sqlite'),
        APP_MODE: 'live',
        VITE_APP_MODE: 'live',
        VITE_API_BASE_URL: '/api/v1',
        API_PORT: '3097',
        WEB_PORT: '5197',
        ALLOWED_ORIGINS: 'http://127.0.0.1:5197,http://localhost:5197',
      },
    },
  )
  if (child.error) throw child.error
  process.exitCode = child.status ?? 1
} finally {
  rmSync(dir, { recursive: true, force: true })
}

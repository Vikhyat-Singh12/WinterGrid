import { startLocalScheduler } from './services/monitorScheduler'
import { createServer } from 'node:http'
import { LocalDatabase } from './database/sqliteDatabase'
import { handle, mode } from './apiRoutes'
if (mode === 'aws' || process.env.AWS_LAMBDA_FUNCTION_NAME)
  throw Error('Use the Lambda entry point for AWS mode')
const allowed = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173').split(',')
if (process.env.ENABLE_EMAIL === 'true') throw Error('Email alerts require an authorized AWS deployment')
const liveDB = new LocalDatabase(process.env.WG_LOCAL_FILE)
startLocalScheduler(liveDB)
let count = 0,
  authCount = 0
setInterval(() => {
  count = 0
  authCount = 0
}, 60000).unref()
createServer(async (req, res) => {
  const headers = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, String(v)]))
  const origin = headers.origin
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  function fail(status: number, message: string) {
    res.writeHead(status).end(JSON.stringify({ message, requestId: crypto.randomUUID() }))
  }
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(headers.host) || (origin && !allowed.includes(origin)))
    return fail(403, 'Origin denied')
  if (origin) res.setHeader('Access-Control-Allow-Origin', origin)
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET, PATCH, POST, DELETE')
    res.setHeader('Access-Control-Allow-Headers', 'content-type,authorization,x-simulation')
    res.writeHead(204).end()
    return
  }
  if (++count > 500) return fail(429, 'Please wait before retrying.')
  try {
    const url = new URL(req.url || '/', 'http://localhost')
    if (url.pathname === '/api/v1/session' && req.method === 'POST' && ++authCount > 24)
      return fail(429, 'Too many logins. Wait a minute.')
    let body = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      body += chunk
      if (body.length > 64000) return fail(400, 'Body too large')
    }
    const r = await handle(
      {
        headers,
        path: url.pathname === '/health' ? '/api/v1/health' : url.pathname,
        method: req.method || 'GET',
        query: url.searchParams,
        body,
      },
      liveDB,
    )
    res.setHeader('X-Request-Id', r.requestId)
    res.writeHead(r.status).end(JSON.stringify(r.data))
  } catch {
    fail(400, 'Incomplete request')
  }
}).listen(Number(process.env.API_PORT || 3001), '127.0.0.1')

import { writeFileSync } from 'node:fs'
import { stringify } from 'yaml'
import { z } from 'zod'
import {
  monitorAction,
  tripInput,
  road,
  outdoor,
  preferences,
  planData,
  health,
} from '../shared/dataModels'
import { trip } from '../backend/demo/simulatedForecasts'
import { localSession } from '../backend/services/accounts'
const inputs = {
  Monitor: monitorAction,
  LocalSession: localSession,
  Trip: tripInput,
  Road: road,
  Outdoor: outdoor,
  Preferences: preferences,
  Plan: planData,
  EditPlan: planData.partial().extend({ revision: z.int() }),
  Mark: z.strictObject({ read: z.boolean() }),
}
const schemas: Record<string, unknown> = Object.fromEntries(
  Object.entries(inputs).map(([k, s]) => [k, z.toJSONSchema(s)]),
)
schemas.Analysis = {
  type: 'object',
  required: [
    'status',
    'dataMode',
    'provider',
    'generatedAt',
    'policyVersion',
    'coverage',
    'baseline',
    'candidates',
    'recommendedId',
    'reasons',
    'warnings',
    'tradeOffs',
  ],
  properties: {
    status: { type: 'string' },
    dataMode: { enum: ['live', 'demo', 'aws'] },
    generatedAt: { type: 'string', format: 'date-time' },
    baseline: { type: 'object' },
    candidates: { type: 'array', items: { type: 'object' } },
    recommendedId: { type: ['string', 'null'] },
  },
}
const timestamp = { type: 'string', format: 'date-time' }
const readings = z.array(
  z.object({
    label: z.string(),
    visibility: z.number().nullable(),
    pm25: z.number().nullable(),
    pm10: z.number().nullable(),
    temperature: z.number().nullable(),
    wind: z.number().nullable(),
    precipitation: z.number().nullable(),
    weather: z.array(z.string()).optional(),
    stale: z.boolean().optional(),
  }),
)
schemas.Monitoring = {
  type: 'object',
  required: ['state', 'current', 'changes'],
  properties: {
    state: { enum: ['off', 'active', 'paused', 'completed'] },
    lastChecked: timestamp,
    nextCheck: timestamp,
    finish: timestamp,
    failure: { type: 'string' },
    changes: { type: 'array', items: { type: 'string' } },
    previous: z.toJSONSchema(readings),
    current: z.toJSONSchema(readings),
    proposal: {
      type: 'object',
      properties: { summary: { type: 'string' }, input: z.toJSONSchema(planData.shape.input) },
    },
  },
}
schemas.SavedPlan = {
  type: 'object',
  required: ['id', 'title', 'input', 'revision', 'start', 'alerts', 'summary'],
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    input: z.toJSONSchema(planData.shape.input),
    revision: { type: 'integer' },
    alerts: { type: 'boolean' },
    start: timestamp,
    generatedAt: timestamp,
    summary: { type: 'string' },
    status: { type: 'string' },
    watch: { $ref: '#/components/schemas/Monitoring' },
  },
}
schemas.Alert = {
  type: 'object',
  required: ['id', 'title', 'at', 'read', 'to'],
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    at: timestamp,
    read: { type: 'boolean' },
    to: { type: 'string' },
    details: { type: 'array', items: { type: 'string' } },
  },
}
schemas.Itinerary = {
  type: 'object',
  required: ['order', 'steps', 'minutes', 'km', 'start', 'end', 'exposure', 'issues'],
  properties: {
    order: { type: 'array', items: { type: 'integer' } },
    start: timestamp,
    end: timestamp,
    minutes: { type: 'number' },
    km: { type: 'number' },
    issues: { type: 'array', items: { type: 'string' } },
    exposure: { type: ['number', 'null'] },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        required: ['name', 'start', 'arrival', 'visit', 'end', 'drive', 'sections'],
        properties: {
          start: timestamp,
          arrival: timestamp,
          visit: timestamp,
          end: timestamp,
          name: { type: 'string' },
          hour: { type: 'object' },
          drive: { type: 'object' },
          sections: { type: 'array', items: { type: 'object' } },
        },
      },
    },
  },
}
schemas.TripResult = {
  allOf: [
    { $ref: '#/components/schemas/Analysis' },
    {
      type: 'object',
      required: ['best', 'shape'],
      properties: {
        baseline: { $ref: '#/components/schemas/Itinerary' },
        best: { anyOf: [{ $ref: '#/components/schemas/Itinerary' }, { type: 'null' }] },
        shape: { type: 'array', items: { type: 'array', items: { type: 'object' } } },
      },
    },
  ],
}
schemas.Error = {
  type: 'object',
  required: ['message', 'requestId'],
  properties: { message: { type: 'string' }, requestId: { type: 'string' } },
}
const endpoints: [string, string, string, (keyof typeof inputs)?][] = [
  ['GET', '/health', 'Availability and version'],
  ['POST', '/session', 'Local only. Start a temporary session, sign in or register', 'LocalSession'],
  ['DELETE', '/session', 'Local only. Revoke the current session'],
  ['GET', '/me', 'Trusted account profile'],
  ['PATCH', '/me', 'Update own preferences', 'Preferences'],
  ['GET', '/locality', 'Approximate city and region for a selected location'],
  ['GET', '/places', 'Public places'],
  ['GET', '/forecast', 'Forecast hours, quality, units and source'],
  ['POST', '/analyze/trip', 'Optimize a constrained trip of one to five destinations', 'Trip'],
  ['POST', '/analyze/road', 'Compare routes', 'Road'],
  ['POST', '/analyze/outdoor', 'Compare activity windows', 'Outdoor'],
  ['GET', '/plans', 'Own plans'],
  ['POST', '/plans', 'Save validated comparison', 'Plan'],
  ['GET', '/plans/{id}', 'Own plan'],
  ['PATCH', '/plans/{id}', 'Revise plan', 'EditPlan'],
  ['DELETE', '/plans/{id}', 'Remove plan'],
  ['POST', '/plans/{id}/monitor', 'Change monitoring or decide on a proposal', 'Monitor'],
  ['POST', '/plans/{id}/refresh', 'Refresh using saved input'],
  ['GET', '/alerts', 'Own inbox'],
  ['PATCH', '/alerts/{id}', 'Update read status', 'Mark'],
]
const paths: Record<string, Record<string, unknown>> = {}
for (const [method, path, summary, body] of endpoints) {
  const item = {
    $ref: path.startsWith('/alerts') ? '#/components/schemas/Alert' : '#/components/schemas/SavedPlan',
  }
  const response =
    path === '/analyze/trip'
      ? { $ref: '#/components/schemas/TripResult' }
      : method !== 'DELETE' && (path.startsWith('/plans') || path.startsWith('/alerts'))
        ? method === 'GET' && !path.includes('{id}')
          ? { type: 'array', items: item }
          : item
        : path.includes('/analyze/')
          ? { $ref: '#/components/schemas/Analysis' }
          : path === '/health'
            ? { example: health }
            : {}
  const names =
    path === '/forecast'
      ? ['lat', 'lon', 'current']
      : path === '/locality'
        ? ['lat', 'lon']
        : path === '/places'
          ? ['q']
          : path.includes('{id}')
            ? ['id']
            : []
  paths[path] ??= {}
  paths[path][method.toLowerCase()] = {
    summary,
    security: path === '/health' || (path === '/session' && method === 'POST') ? [] : undefined,
    parameters: names.map((name) => ({
      name,
      in: name === 'id' ? 'path' : 'query',
      required: name !== 'date' && name !== 'current',
      schema: { type: ['lat', 'lon'].includes(name) ? 'number' : 'string' },
    })),
    requestBody: body
      ? {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/' + body },
              example: body === 'Road' ? trip : undefined,
            },
          },
        }
      : undefined,
    responses: {
      200: { description: summary, content: { 'application/json': { schema: response } } },
      default: {
        description:
          '400 invalid, 401 unauthenticated, 403 forbidden, 404 inaccessible, 409 conflict, 429 limited, 503 unavailable',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
      },
    },
  }
}
writeFileSync(
  'docs/openapi.yaml',
  stringify(
    {
      openapi: '3.1.0',
      info: {
        title: 'WinterGrid API',
        version: health.version,
        description:
          'Use explicit offsets in requests. Local development also accepts Authorization Demo followed by a fixture subject.',
      },
      servers: [{ url: '/api/v1' }],
      security: [{ bearer: [] }],
      paths,
      components: {
        securitySchemes: {
          bearer: {
            type: 'http',
            scheme: 'bearer',
            description: 'Local live session token or Cognito access JWT in AWS mode.',
          },
        },
        schemas,
      },
    },
    { aliasDuplicateObjects: false },
  ),
)

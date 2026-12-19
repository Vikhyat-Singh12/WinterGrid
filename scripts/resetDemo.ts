import { people, clock, date } from '../shared/demoUsersAndPlaces'
import { iso } from '../shared/dataModels'
console.log(
  'Winter morning',
  date,
  iso(clock()),
  people.map((p) => p.sub),
)
try {
  const res = await fetch('http://127.0.0.1:' + (process.env.API_PORT || 3001) + '/api/v1/demo/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) throw Error('Reset failed ' + res.status)
  console.log('Local demo reset')
} catch (e) {
  if (e instanceof TypeError && String(e.cause).includes('ECONNREFUSED'))
    console.log('Offline. Fixtures load on first explicit demo use.')
  else throw e
}

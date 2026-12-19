import { ist, type Identity, type Place } from './dataModels'
export const date = '2026-12-19'
export const clock = () => Date.parse(ist('2026-12-18', '18:00'))
export const people: Identity[] = [
  { sub: 'traveller', name: 'Aarav Joshi', role: 'GENERAL_USER' },
  { sub: 'second', name: 'Second traveller', role: 'GENERAL_USER' },
]
export const places: Place[] = [
  { name: 'Gomti Nagar, Lucknow', lat: 26.859, lon: 81.01 },
  { name: 'Barabanki Junction', lat: 26.93, lon: 81.195 },
  { name: 'Hazratganj, Lucknow', lat: 26.85, lon: 80.94 },
  { name: 'India Gate, Delhi', lat: 28.6129, lon: 77.2295 },
]
export const coords = ({ lat, lon }: Place) => ({ lat, lon })

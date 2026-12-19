import { people } from '../../shared/demoUsersAndPlaces'
import { Memory, profileKey, setStore, store } from '../database/dataStore'
export async function resetDemoData() {
  setStore(new Memory())
  await store.commit(people.map((value) => ({ ...profileKey(value.sub), value })))
}

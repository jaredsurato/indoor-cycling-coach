const endpoint = '/api/workouts';
const filePrefix = 'cycling-coach.zwo.';

export async function sharedWorkouts() {
  const response = await fetch(endpoint, {cache: 'no-store', signal: AbortSignal.timeout(10000)});
  if (!response.ok) throw new Error('Could not load the shared workout library.');
  const records = await response.json();
  if (!Array.isArray(records)) throw new Error('The shared workout library is unavailable.');
  return records;
}

export async function saveSharedWorkout(xml, filename) {
  const response = await fetch(endpoint, {method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({xml, filename}), signal: AbortSignal.timeout(10000)});
  if (!response.ok) throw new Error('Could not save this workout to the Mac.');
  const {id} = await response.json();
  if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) throw new Error('The Mac did not confirm the save.');
  return id;
}

export function browserWorkouts() {
  const records = [];
  let unreadable = 0;
  for (const key of Object.keys(localStorage).filter(key => key.startsWith(filePrefix))) {
    try {
      const {xml, filename} = JSON.parse(localStorage.getItem(key));
      records.push({xml, filename, id: key.slice(filePrefix.length)});
    } catch { unreadable++; }
  }
  return {records, unreadable};
}

export function saveBrowserWorkout(id, xml, filename) {
  localStorage.setItem(filePrefix + id, JSON.stringify({xml, filename}));
}

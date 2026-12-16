// Scratch A2A client -- Node 20+ ESM, built-in fetch only, no dependencies.
// Plays a second, independent agent talking to reservation-service over A2A
// (not Cursor). Hardcoded BLR-001 / DELUXE / 3 rooms to show the round trip.
//
// Needs reservation-service running on :8080 with its A2A interface mounted.
//
//   node scratch/a2a-client.mjs

const BASE_URL = 'http://localhost:8080';

async function getJson(url, options) {
  const response = await fetch(url, options);
  const body = await response.json();
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${JSON.stringify(body)}`);
  }
  return body;
}

async function sendTask(skill, input) {
  return getJson(`${BASE_URL}/a2a/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ skill, input }),
  });
}

const card = await getJson(`${BASE_URL}/.well-known/agent-card.json`);
console.log('Advertised skills:', card.skills);

const capacity = await sendTask('get_capacity', {
  propertyId: 'BLR-001',
  roomType: 'DELUXE',
});
console.log('\nget_capacity (DELUXE rooms remaining at BLR-001):');
console.log(JSON.stringify(capacity, null, 2));

const availability = await sendTask('check_availability', {
  propertyId: 'BLR-001',
  roomType: 'DELUXE',
  rooms: 3,
});
console.log('\ncheck_availability (is 3 rooms within that capacity):');
console.log(JSON.stringify(availability, null, 2));

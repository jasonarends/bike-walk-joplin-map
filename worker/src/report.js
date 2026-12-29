const AREA = { west: -94.9, east: -94.0, south: 36.8, north: 37.4 };
const MAX_POINTS = 500;
const CHOICES = {
  submission_type: ['problem', 'route', 'good'],
  mode: ['pedestrian', 'cyclist', 'both'],
  severity: ['low', 'medium', 'high'],
  frequency: ['daily', 'weekly', 'occasionally', 'first-time'],
};
const ISSUES = [
  'missing-sidewalk', 'poor-pavement', 'no-bike-lane', 'unsafe-crossing', 'flooding',
  'poor-lighting', 'speeding', 'missing-signage', 'other',
];

const UNSAFE_TO_DISPLAY = /(?![\n\t])[\p{Cc}\u202A-\u202E\u2066-\u2069]/gu;

/** Returns value without control characters and text-direction overrides that can disguise what it says. */
export function stripUnsafeCharacters(value) {
  return value.replace(UNSAFE_TO_DISPLAY, '');
}

/** Signals a report the sender can correct; the message is safe to show them. */
export class InvalidReport extends Error {}

function choice(input, field, required) {
  const value = input[field] ?? null;
  if (value === null && !required) return null;
  if (!CHOICES[field].includes(value)) throw new InvalidReport(`Choose a valid ${field.replace('_', ' ')}.`);
  return value;
}

function text(input, field, maxLength) {
  const value = input[field] ?? null;
  if (value === null) return null;
  if (typeof value !== 'string') throw new InvalidReport(`The ${field} must be text.`);
  const trimmed = stripUnsafeCharacters(value).trim();
  if (trimmed.length > maxLength) throw new InvalidReport(`Keep the ${field} under ${maxLength} characters.`);
  return trimmed || null;
}

function point(position) {
  if (!Array.isArray(position) || !position.slice(0, 2).every(Number.isFinite) || position.length < 2) {
    throw new InvalidReport('The location is not valid.');
  }
  const [lon, lat] = position;
  if (lon < AREA.west || lon > AREA.east || lat < AREA.south || lat > AREA.north) {
    throw new InvalidReport('Choose a location in the Joplin area.');
  }
  return [lon, lat];
}

function points(positions, minimum) {
  if (!Array.isArray(positions) || positions.length < minimum) throw new InvalidReport('The location is not valid.');
  if (positions.length > MAX_POINTS) throw new InvalidReport('That shape is too detailed. Draw a simpler one.');
  return positions.map(point);
}

function geometry(input) {
  const { type, coordinates } = input.geojson ?? {};
  if (type === 'Point') return { type, coordinates: point(coordinates) };
  if (type === 'LineString') return { type, coordinates: points(coordinates, 2) };
  if (type === 'Polygon' && Array.isArray(coordinates) && coordinates.length === 1) {
    return { type, coordinates: [points(coordinates[0], 4)] };
  }
  throw new InvalidReport('The location is not valid.');
}

function email(input) {
  const value = text(input, 'email', 254);
  if (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new InvalidReport('Check the email address.');
  return value;
}

function issues(input) {
  const value = input.issues ?? [];
  if (!Array.isArray(value) || value.length > ISSUES.length || !value.every(issue => ISSUES.includes(issue))) {
    throw new InvalidReport('Choose issues from the list.');
  }
  return [...new Set(value)];
}

/** Returns a cleaned report holding only known fields; throws InvalidReport when one is wrong. */
export function parseReport(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new InvalidReport('The report is not valid.');
  return {
    geojson: JSON.stringify(geometry(input)),
    submission_type: choice(input, 'submission_type', true),
    mode: choice(input, 'mode', true),
    issues: JSON.stringify(issues(input)),
    description: text(input, 'description', 2000),
    frequency: choice(input, 'frequency', false),
    severity: choice(input, 'severity', false),
    name: text(input, 'name', 100),
    email: email(input),
    followup: input.followup === true ? 1 : 0,
  };
}

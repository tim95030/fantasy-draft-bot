const { version } = require('../../package.json');

class FantraxApiError extends Error {
  constructor(message, endpoint, code = 'FANTRAX_API_ERROR', status) {
    super(message);
    this.name = 'FantraxApiError';
    this.code = code;
    this.endpoint = endpoint;
    this.status = status;
  }
}

/** Official API calls accept the key in a JSON POST body, keeping it out of URLs and logs. */
async function requestGeneral(endpoint, params = {}, { fetcher = fetch, apiKey = process.env.FANTRAX_API_KEY } = {}) {
  if (!/^get[A-Za-z]+$/.test(endpoint)) throw new Error('Invalid Fantrax endpoint');
  const key = String(apiKey || '').trim();
  if (!key) throw new FantraxApiError(
    'Fantrax now requires an API key. The bot administrator must configure FANTRAX_API_KEY before roster commands can run.',
    endpoint, 'FANTRAX_API_KEY_REQUIRED');
  const safe = (value) => String(value).split(key).join('[redacted]').slice(0, 800);
  const url = new URL(`https://www.fantrax.com/fxea/general/${endpoint}`);
  // League routing reads query parameters before JSON parsing; player endpoints read the body.
  for (const [name, value] of Object.entries(params)) {
    if (name !== 'apiKey' && value !== undefined) url.searchParams.set(name, String(value));
  }
  let response;
  try {
    response = await fetcher(url.toString(), {
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json',
        'User-Agent': `fantasy-draft-bot/${version} (+discord)` },
      body: JSON.stringify({ ...params, apiKey: key }), signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new FantraxApiError(`Fantrax request failed (${endpoint}): ${safe(err.message || 'network error')}`, endpoint);
  }
  if (!response.ok) throw new FantraxApiError(`Fantrax HTTP ${response.status} (${endpoint})`, endpoint, 'FANTRAX_API_ERROR', response.status);
  let data;
  try { data = await response.json(); } catch {
    throw new FantraxApiError(`Fantrax returned invalid JSON (${endpoint})`, endpoint);
  }
  if (data?.error) {
    const error = data.error;
    const detail = typeof error === 'string' ? error : error.message || error.text || error.code || 'request rejected';
    throw new FantraxApiError(`Fantrax API error (${endpoint}): ${safe(detail)}`, endpoint);
  }
  if (!data || typeof data !== 'object') throw new FantraxApiError(`Fantrax returned an invalid response (${endpoint})`, endpoint);
  return data;
}

module.exports = { FantraxApiError, requestGeneral };

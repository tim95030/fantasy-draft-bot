const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const paths = require('../paths');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fantrax-api-'));
paths.DATA = dir;
paths.CONFIG_JSON = path.join(dir, 'config.json');
paths.AUDIT_LOG = path.join(dir, 'audit.jsonl');
fs.writeFileSync(paths.CONFIG_JSON, '{}');
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const { requestGeneral, FantraxApiError } = require('../draft/fantraxApi');
const fantrax = require('../draft/fantrax');
const { failureKindFromErr, serializeErr } = require('./txnLog');
const { formatTxnCommandError } = require('./reply');
const snapshot = require('./snapshot');
const common = require('./common');
const threads = require('./threads');
const registry = require('./registry');
const { fileDrop } = require('./drops');
const key = 'private-test-key';
const response = (data) => ({ ok: true, json: async () => data });

function env(t, league) {
  const previous = { key: process.env.FANTRAX_API_KEY, league: process.env.FANTRAX_LEAGUE_ID };
  process.env.FANTRAX_API_KEY = key; process.env.FANTRAX_LEAGUE_ID = league;
  t.after(() => {
    for (const [name, value] of [['FANTRAX_API_KEY', previous.key], ['FANTRAX_LEAGUE_ID', previous.league]]) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  });
}

test('missing credentials fail before sending an unauthenticated request', async () => {
  await assert.rejects(requestGeneral('getTeamRosters', { leagueId: 'league' }, { apiKey: '',
    fetcher: () => { throw Error('Must not call Fantrax'); } }), (err) => {
    assert.equal(err.code, 'FANTRAX_API_KEY_REQUIRED');
    assert.match(err.message, /configure FANTRAX_API_KEY/); return true;
  });
});

test('official API requests carry the key only in the JSON body and retain query parameters', async () => {
  const result = await requestGeneral('getPlayerIds', { sport: 'NHL' }, { apiKey: key, fetcher: async (url, options) => {
    assert.equal(url, 'https://www.fantrax.com/fxea/general/getPlayerIds?sport=NHL');
    assert.ok(!url.includes(key)); assert.equal(options.method, 'POST');
    assert.deepEqual(JSON.parse(options.body), { sport: 'NHL', apiKey: key });
    assert.equal(options.headers['Content-Type'], 'application/json');
    assert.match(options.headers['User-Agent'], /^fantasy-draft-bot\//); assert.ok(options.signal);
    return response({ players: [] });
  } });
  assert.deepEqual(result, { players: [] });
});

test('structured HTTP-200 errors are readable, classified as upstream errors, and redact credentials', async () => {
  await assert.rejects(requestGeneral('getTeamRosters', {}, { apiKey: key,
    fetcher: async () => response({ error: { code: 'WARNING', message: `This API requires an API key: ${key}` } }) }), (err) => {
    assert.ok(err instanceof FantraxApiError); assert.match(err.message, /This API requires an API key/);
    assert.equal(failureKindFromErr(err), 'fantrax_api');
    const output = JSON.stringify(serializeErr(err)) + formatTxnCommandError(err, 'drops', '#drops');
    assert.ok(!output.includes(key)); assert.ok(!output.includes('[object Object]'));
    assert.equal(err.endpoint, 'getTeamRosters'); return true;
  });
});

test('HTTP, invalid JSON, and network failures remain actionable without leaking a key', async () => {
  for (const fetcher of [async () => ({ ok: false, status: 403 }), async () => ({ ok: true, json: () => { throw Error(key); } }),
    async () => { throw Error(`socket error for ${key}`); }]) {
    await assert.rejects(requestGeneral('getLeagueInfo', {}, { apiKey: key, fetcher }), (err) => {
      assert.equal(err.code, 'FANTRAX_API_ERROR'); assert.ok(!JSON.stringify(serializeErr(err)).includes(key)); return true;
    });
  }
});

const roster = { rosters: { team: { teamName: 'Example', rosterItems: [
  { id: 'player1', contract: { name: 'Minors' }, salary: 850000, status: 'MINORS', position: 'G' },
] } } };
function dropFixture(t, league) {
  env(t, league); registry.saveRegistry({});
  const player = { id: 'player1', name: 'Test Goalie', position: 'G', team: 'NYI' };
  t.mock.method(snapshot, 'getSnapshot', async () => ({ directory: new Map([[player.id, player]]) }));
  t.mock.method(common, 'txnConfig', () => ({ dropsChannelId: 'drops', dropCooldownHours: 48 }));
  return player;
}

test('drop filing works through the authenticated roster client without changing transaction behavior', async (t) => {
  dropFixture(t, 'success-league'); const messages = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.equal(url, 'https://www.fantrax.com/fxea/general/getTeamRosters?leagueId=success-league');
    assert.deepEqual(JSON.parse(options.body), { leagueId: 'success-league', apiKey: key });
    return response(roster);
  });
  t.mock.method(threads, 'createThread', async () => ({ id: 'drop-thread', archived: false,
    send: async ({ content }) => { messages.push(content); } }));
  const result = await fileDrop({ client: { channels: { fetch: async () => ({ id: 'drops' }) } },
    teamName: 'Example', playerId: 'player1', byUserId: 'owner' });
  assert.equal(result.thread.id, 'drop-thread'); assert.match(messages[0], /Example are dropping Test Goalie/);
  assert.ok(registry.loadDrops().some(d => d.playerId === 'player1' && d.teamName === 'Example'));
});

test('API denial cannot create a Discord thread or record a drop and a later retry can recover', async (t) => {
  dropFixture(t, 'denied-league'); const before = registry.loadDrops(); let denied = true;
  t.mock.method(global, 'fetch', async () => response(denied ?
    { error: { message: 'This API requires an API key.' } } : roster));
  await assert.rejects(fileDrop({ client: { channels: { fetch: () => { throw Error('Must not mutate Discord'); } } },
    teamName: 'Example', playerId: 'player1', byUserId: 'owner' }), /This API requires an API key/);
  assert.deepEqual(registry.loadDrops(), before);
  assert.deepEqual(registry.loadRegistry(), {});
  denied = false;
  assert.equal((await fantrax.fetchRosterOwnership({ force: true })).byPlayerId.get('player1'), 'Example');
});

test('directory and team-list requests use the same authenticated client', async (t) => {
  env(t, 'directory-league'); const seen = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    const params = JSON.parse(options.body); assert.equal(params.apiKey, key); seen.push(new URL(url).pathname.split('/').pop());
    return response(new URL(url).pathname.endsWith('getPlayerIds') ? { a: { fantraxId: 'iplayer1', name: 'Goalie, Test', position: 'G', team: 'NYI' } } :
      { teamInfo: { a: { id: 'team', name: 'Example' } } });
  });
  assert.equal((await fantrax.fetchPlayerDirectory()).get('player1').name, 'Test Goalie');
  assert.deepEqual(await fantrax.fetchLeagueTeams(), [{ id: 'team', name: 'Example' }]);
  assert.deepEqual(seen, ['getPlayerIds', 'getLeagueInfo']);
});


test('league routing receives leagueId in the URL while authentication remains in the JSON body', async () => {
  for (const endpoint of ['getLeagueInfo', 'getTeamRosters']) {
    await requestGeneral(endpoint, { leagueId: 'league-id' }, { apiKey: key, fetcher: async (url, options) => {
      const target = new URL(url);
      assert.equal(target.searchParams.get('leagueId'), 'league-id');
      assert.equal(target.searchParams.has('apiKey'), false);
      assert.deepEqual(JSON.parse(options.body), { leagueId: 'league-id', apiKey: key });
      return response({ ok: true });
    } });
  }
});

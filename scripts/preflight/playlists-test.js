// Exercises the real playlist/library routes against an in-memory stand-in database.
const path = require('path');
const ROOT = process.env.ROOT || process.cwd();
process.env.JWT_SECRET = 'preflight';
const Module = require('module');

// ---- tiny in-memory prisma ----
const T = { playlist: [], playlistTrack: [], savedPlaylist: [], savedTrack: [], track: [], user: [] };
let seq = 0;
const matches = (row, where = {}) => Object.entries(where).every(([k, v]) => {
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('in' in v) return v.in.includes(row[k]);
    if ('not' in v) return row[k] !== v.not;
    return true;
  }
  return row[k] === v;
});
const uniqWhere = (where) => { // compound keys like userId_playlistId
  const [k, v] = Object.entries(where)[0];
  return k.includes('_') && typeof v === 'object' ? v : where;
};
function table(name) {
  const rows = T[name];
  const t = {
    findUnique: async ({ where }) => rows.find((r) => matches(r, uniqWhere(where))) || null,
    findMany: async ({ where, orderBy, take, include } = {}) => {
      let out = rows.filter((r) => matches(r, where));
      if (orderBy) { const [k, d] = Object.entries(orderBy)[0]; out = [...out].sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * (d === 'desc' ? -1 : 1)); }
      if (take) out = out.slice(0, take);
      if (include && include._count) out = out.map((r) => ({ ...r, _count: { tracks: T.playlistTrack.filter((x) => x.playlistId === r.id).length } }));
      return out.map((r) => (include ? r : { ...r }));
    },
    count: async ({ where } = {}) => rows.filter((r) => matches(r, where)).length,
    create: async ({ data }) => { const r = { id: 'id' + String(++seq).padStart(8, '0'), createdAt: new Date(), updatedAt: new Date(), ...data }; rows.push(r); return { ...r }; },
    update: async ({ where, data }) => { const r = rows.find((x) => matches(x, uniqWhere(where))); if (!r) throw new Error('missing'); Object.assign(r, data); return { ...r }; },
    delete: async ({ where }) => { const i = rows.findIndex((x) => matches(x, where)); const [r] = rows.splice(i, 1);
      if (name === 'playlist') { ['playlistTrack', 'savedPlaylist'].forEach((n) => { T[n] = T[n].filter((x) => x.playlistId !== r.id); }); }
      return r; },
    deleteMany: async ({ where }) => { let n = 0; for (let i = rows.length - 1; i >= 0; i--) if (matches(rows[i], where)) { rows.splice(i, 1); n++; } return { count: n }; },
    aggregate: async ({ where }) => ({ _max: { position: Math.max(-Infinity, ...rows.filter((r) => matches(r, where)).map((r) => r.position)) === -Infinity ? null : Math.max(...rows.filter((r) => matches(r, where)).map((r) => r.position)) } }),
  };
  return t;
}
// playlistTrack/savedTrack compound keys are stored flat, so uniqWhere flattens them.
const prismaFake = {
  playlist: table('playlist'), playlistTrack: table('playlistTrack'), savedPlaylist: table('savedPlaylist'),
  savedTrack: table('savedTrack'), track: table('track'), user: table('user'),
  $executeRaw: async () => 0,
  $transaction: async (fn) => fn(prismaFake),
};
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === '@mhc/database') return { prisma: prismaFake };
  return origLoad.call(this, req, ...rest);
};

const req2 = (m) => require(require.resolve(m, { paths: [path.join(ROOT, 'services/media-service'), path.join(ROOT, 'packages/common'), ROOT] }));
const express = req2('express');
const jwt = req2('jsonwebtoken');
const { playlistRouter, libraryRouter } = require(path.join(ROOT, 'services/media-service/dist/playlists'));
const { catalogRouter } = require(path.join(ROOT, 'services/media-service/dist/catalog'));

const app = express();
app.use(express.json());
app.use('/playlists', playlistRouter);
app.use('/library', libraryRouter);
app.use('/tracks', catalogRouter);

const tok = (userId, role = 'USER') => jwt.sign({ userId, email: userId + '@x.com', role }, 'preflight');
let fails = 0; const ok = (n, c) => { if (!c) { fails++; console.log('FAIL', n); } };

const server = app.listen(0, async () => {
  const base = 'http://127.0.0.1:' + server.address().port;
  const call = async (method, url, who, body) => {
    const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(who ? { authorization: 'Bearer ' + tok(...[].concat(who)) } : {}) }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch {}
    return { s: r.status, j };
  };
  const mkTrack = (id, status, userId = 'artist1', aiStatus = 'human') => T.track.push({ id, title: 'T ' + id, isrc: null, aiStatus, status, userId, createdAt: new Date() });
  T.user.push({ id: 'artist1', username: 'ism', displayName: 'ISM' }, { id: 'u1', username: 'fan1', displayName: null }, { id: 'u2', username: 'fan2', displayName: null });
  ['track0001', 'track0002', 'track0003'].forEach((id) => mkTrack(id, 'active'));
  mkTrack('pending01', 'pending'); mkTrack('removed01', 'removed'); mkTrack('bezalel01', 'active', 'artist1', 'ai_generated');

  // auth required
  ok('anon cannot create', (await call('POST', '/playlists', null, { name: 'x' })).s === 401);
  ok('anon cannot read library', (await call('GET', '/library', null)).s === 401);
  // create + validation
  ok('empty name rejected', (await call('POST', '/playlists', 'u1', { name: '   ' })).s === 400);
  ok('bad isPublic rejected', (await call('POST', '/playlists', 'u1', { name: 'a', isPublic: 'maybe' })).s === 400);
  let r = await call('POST', '/playlists', 'u1', { name: '  Late\u0000 night  ', description: 'x'.repeat(900), isPublic: false });
  ok('create ok', r.s === 201 && r.j.playlist.name === 'Late night');
  const pid = r.j.playlist.id;
  ok('description capped', T.playlist[0].description.length === 500);
  r = await call('POST', '/playlists', 'u1', { name: 'Public one', isPublic: true });
  const pub = r.j.playlist.id;
  // privacy
  ok('private hidden from other user (404)', (await call('GET', '/playlists/' + pid, 'u2')).s === 404);
  ok('private hidden from anonymous', (await call('GET', '/playlists/' + pid, null)).s === 404);
  ok('owner reads private', (await call('GET', '/playlists/' + pid, 'u1')).s === 200);
  ok('admin reads private', (await call('GET', '/playlists/' + pid, ['adm', 'ADMIN'])).s === 200);
  ok('public readable anonymously', (await call('GET', '/playlists/' + pub, null)).s === 200);
  ok('bad id rejected', (await call('GET', '/playlists/..%2F..', 'u1')).s === 400);
  // adding tracks
  ok('add active track', (await call('POST', `/playlists/${pid}/tracks`, 'u1', { trackId: 'track0001' })).s === 201);
  ok('duplicate -> 409', (await call('POST', `/playlists/${pid}/tracks`, 'u1', { trackId: 'track0001' })).s === 409);
  ok('pending track refused', (await call('POST', `/playlists/${pid}/tracks`, 'u1', { trackId: 'pending01' })).s === 404);
  ok('removed track refused', (await call('POST', `/playlists/${pid}/tracks`, 'u1', { trackId: 'removed01' })).s === 404);
  ok('unknown track refused', (await call('POST', `/playlists/${pid}/tracks`, 'u1', { trackId: 'nosuchtrack' })).s === 404);
  ok('other user cannot add', (await call('POST', `/playlists/${pid}/tracks`, 'u2', { trackId: 'track0002' })).s === 404);
  ok('other user cannot add to PUBLIC list (403)', (await call('POST', `/playlists/${pub}/tracks`, 'u2', { trackId: 'track0002' })).s === 403);
  ok('admin cannot add to others list', (await call('POST', `/playlists/${pub}/tracks`, ['adm', 'ADMIN'], { trackId: 'track0002' })).s === 403);
  await call('POST', `/playlists/${pid}/tracks`, 'u1', { trackId: 'track0002' });
  await call('POST', `/playlists/${pid}/tracks`, 'u1', { trackId: 'bezalel01' });
  r = await call('GET', '/playlists/' + pid, 'u1');
  ok('order = insert order', r.j.tracks.map((t) => t.id).join() === 'track0001,track0002,bezalel01');
  ok('AI label shown on track', r.j.tracks[2].industryLabel === 'AI-Generated' && r.j.tracks[0].industryLabel === null);
  ok('creator name shown', r.j.tracks[0].creator === 'ISM');
  // tracks that stop being active disappear from the list
  T.track.find((t) => t.id === 'track0002').status = 'removed';
  r = await call('GET', '/playlists/' + pid, 'u1');
  ok('removed track hidden from playlist', r.j.tracks.map((t) => t.id).join() === 'track0001,bezalel01');
  T.track.find((t) => t.id === 'track0002').status = 'active';
  // reorder
  ok('reorder wrong set rejected', (await call('PUT', `/playlists/${pid}/order`, 'u1', { trackIds: ['track0001'] })).s === 400);
  ok('reorder duplicates rejected', (await call('PUT', `/playlists/${pid}/order`, 'u1', { trackIds: ['track0001', 'track0001', 'track0002'] })).s === 400);
  ok('reorder foreign track rejected', (await call('PUT', `/playlists/${pid}/order`, 'u1', { trackIds: ['track0001', 'track0002', 'track0003'] })).s === 400);
  ok('reorder ok', (await call('PUT', `/playlists/${pid}/order`, 'u1', { trackIds: ['bezalel01', 'track0001', 'track0002'] })).s === 200);
  r = await call('GET', '/playlists/' + pid, 'u1');
  ok('new order applied', r.j.tracks.map((t) => t.id).join() === 'bezalel01,track0001,track0002');
  ok('other user cannot reorder', (await call('PUT', `/playlists/${pid}/order`, 'u2', { trackIds: [] })).s === 404);
  // remove track
  ok('remove track', (await call('DELETE', `/playlists/${pid}/tracks/track0001`, 'u1')).s === 200);
  r = await call('GET', '/playlists/' + pid, 'u1');
  ok('track removed', r.j.tracks.length === 2);
  // edit / publish
  ok('other user cannot edit', (await call('PATCH', '/playlists/' + pub, 'u2', { name: 'hijack' })).s === 403);
  ok('empty patch rejected', (await call('PATCH', '/playlists/' + pub, 'u1', {})).s === 400);
  r = await call('PATCH', '/playlists/' + pid, 'u1', { isPublic: true, name: 'Now public' });
  ok('owner can publish + rename', r.s === 200 && r.j.playlist.isPublic === true && r.j.playlist.name === 'Now public');
  // saving others' playlists
  ok('cannot save own', (await call('POST', `/playlists/${pid}/save`, 'u1')).s === 400);
  ok('save public of others', (await call('POST', `/playlists/${pid}/save`, 'u2')).s === 201);
  ok('save twice is harmless', (await call('POST', `/playlists/${pid}/save`, 'u2')).s === 201 && T.savedPlaylist.length === 1);
  await call('PATCH', '/playlists/' + pid, 'u1', { isPublic: false });
  ok('cannot save a private playlist', (await call('POST', `/playlists/${pid}/save`, 'u2')).s === 404);
  r = await call('GET', '/library', 'u2');
  ok('library hides saved playlist once made private', r.s === 200 && r.j.saved.length === 0);
  await call('PATCH', '/playlists/' + pid, 'u1', { isPublic: true });
  r = await call('GET', '/library', 'u2');
  ok('library shows saved playlist', r.j.saved.length === 1 && r.j.saved[0].trackCount === 2);
  r = await call('GET', '/playlists/' + pid, 'u2');
  ok('viewer sees saved flag, not owner', r.j.playlist.saved === true && r.j.playlist.isOwner === false);
  ok('unsave', (await call('DELETE', `/playlists/${pid}/save`, 'u2')).s === 200 && T.savedPlaylist.length === 0);
  // liked tracks
  ok('like active track', (await call('POST', '/library/tracks/track0003', 'u2')).s === 201);
  ok('like twice harmless', (await call('POST', '/library/tracks/track0003', 'u2')).s === 201 && T.savedTrack.length === 1);
  ok('cannot like pending track', (await call('POST', '/library/tracks/pending01', 'u2')).s === 404);
  r = await call('GET', '/library', 'u2');
  ok('library lists liked track', r.j.likedTracks.length === 1 && r.j.likedTracks[0].id === 'track0003');
  T.track.find((t) => t.id === 'track0003').status = 'removed';
  r = await call('GET', '/library', 'u2');
  ok('removed liked track hidden', r.j.likedTracks.length === 0);
  ok('unlike', (await call('DELETE', '/library/tracks/track0003', 'u2')).s === 200 && T.savedTrack.length === 0);
  // limits
  for (let i = 0; i < 99; i++) T.playlist.push({ id: 'seed' + String(i).padStart(6, '0'), ownerId: 'u3', name: 'p' + i, description: null, isPublic: false, createdAt: new Date(), updatedAt: new Date() });
  r = await call('POST', '/playlists', 'u3', { name: 'p99' });
  const r3 = await call('POST', '/playlists', 'u3', { name: 'p100' });
  ok('playlist cap at 100', r.s === 201 && r3.s === 409);
  const full = T.playlist.find((p) => p.ownerId === 'u3').id;
  for (let i = 0; i < 500; i++) T.playlistTrack.push({ id: 'pt' + i, playlistId: full, trackId: 'x' + i, position: i });
  r = await call('POST', `/playlists/${full}/tracks`, 'u3', { trackId: 'track0001' });
  ok('track cap at 500', r.s === 409 && r.j.code === 'PLAYLIST_FULL');
  // delete cascades
  ok('other user cannot delete', (await call('DELETE', '/playlists/' + pid, 'u2')).s === 403);
  ok('admin can delete', (await call('DELETE', '/playlists/' + pid, ['adm', 'ADMIN'])).s === 200);
  ok('delete removed rows', T.playlistTrack.filter((x) => x.playlistId === pid).length === 0);
  ok('deleted playlist is 404', (await call('GET', '/playlists/' + pid, 'u1')).s === 404);

  // public catalog
  r = await call('GET', '/tracks', null);
  ok('catalog public', r.s === 200 && Array.isArray(r.j.tracks));
  ok('catalog hides pending/removed', !r.j.tracks.some((t) => t.id === 'pending01' || t.id === 'removed01'));
  ok('catalog shows AI label', r.j.tracks.find((t) => t.id === 'bezalel01')?.industryLabel === 'AI-Generated');
  ok('catalog track ok', (await call('GET', '/tracks/track0001', null)).s === 200);
  ok('catalog pending 404', (await call('GET', '/tracks/pending01', null)).s === 404);
  ok('catalog bad id 400', (await call('GET', '/tracks/..%2Fx', null)).s === 400);

  console.log('playlists fails=', fails);
  server.close(); process.exit(fails ? 1 : 0);
});

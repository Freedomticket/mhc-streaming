// Public artist pages: only public + front-page artists appear; hidden ones look like they do not exist; nothing private leaks.
const path = require('path');
const ROOT = process.env.ROOT || process.cwd();
process.env.NODE_ENV = 'test';
const Module = require('module');
const T = { artist: [], track: [] };
const matches = (row, where = {}) => Object.entries(where).every(([k, v]) => (row[k] ?? null) === (v ?? null));
const table = (n) => ({
  findFirst: async ({ where }) => { const r = T[n].find((x) => matches(x, where)); return r ? { ...r } : null; },
  findMany: async ({ where, take } = {}) => { let o = T[n].filter((r) => matches(r, where)); if (take) o = o.slice(0, take); return o.map((r) => ({ ...r })); },
});
const prismaFake = { artist: table('artist'), track: table('track') };
const origLoad = Module._load;
Module._load = function (req, ...rest) { if (req === '@mhc/database') return { prisma: prismaFake }; return origLoad.call(this, req, ...rest); };
const req2 = (m) => require(require.resolve(m, { paths: [path.join(ROOT, 'services/media-service'), path.join(ROOT, 'packages/common'), ROOT] }));
const express = req2('express');
const art = require(path.join(ROOT, 'services/media-service/dist/artists'));
let fails = 0; const ok = (n, c) => { if (!c) { fails++; console.log('FAIL', n); } };
const app = express(); app.use('/artists', art.createArtistsRouter());
const srv = app.listen(0);
(async () => {
  const b = 'http://127.0.0.1:' + srv.address().port;
  const get = async (u) => { const r = await fetch(b + u); let j = null; try { j = await r.json(); } catch (e) {} return { s: r.status, j }; };
  const A = (o) => T.artist.push({ id: 'a' + (T.artist.length + 1), theme: 'INFERNO', bio: null, isPublic: false, spotlightMode: 'off', ownerUserId: null, paypalEmail: 'secret@pay.example', bankAccount: 'ENCRYPTED-BANK', ...o });
  A({ name: 'Bezalel Collective', slug: 'bezalel-collective', bio: 'Biblical hip-hop', isPublic: true, spotlightMode: 'manual', ownerUserId: 'u-bez' });
  A({ name: 'ISM', slug: 'ism', isPublic: false, spotlightMode: 'off', ownerUserId: 'u-ism' });
  A({ name: 'Public Not Featured', slug: 'public-not-featured', isPublic: true, spotlightMode: 'off' });
  A({ name: 'Featured Not Public', slug: 'featured-not-public', isPublic: false, spotlightMode: 'manual' });
  T.track.push({ id: 't1', title: 'Active', userId: 'u-bez', status: 'active', aiStatus: 'ai_generated', createdAt: new Date() });
  T.track.push({ id: 't2', title: 'Removed', userId: 'u-bez', status: 'removed', aiStatus: 'ai_generated', createdAt: new Date() });
  T.track.push({ id: 't3', title: 'Pending', userId: 'u-bez', status: 'pending', aiStatus: 'ai_generated', createdAt: new Date() });
  T.track.push({ id: 't4', title: 'Someone else', userId: 'u-other', status: 'active', aiStatus: 'human', createdAt: new Date() });
  T.track.push({ id: 't5', title: 'ISM song', userId: 'u-ism', status: 'active', aiStatus: 'human', createdAt: new Date() });

  let r = await get('/artists');
  ok('list works', r.s === 200 && Array.isArray(r.j.artists));
  ok('only the public, featured artist is listed', r.j.artists.length === 1 && r.j.artists[0].slug === 'bezalel-collective');
  ok('ISM hidden from the list', !JSON.stringify(r.j).toLowerCase().includes('"ism"'));
  ok('no private fields in list', !/paypal|bank|secret|ownerUserId|u-bez/i.test(JSON.stringify(r.j)));
  ok('no invented numbers', !/followers|streams|likes/i.test(JSON.stringify(r.j)));

  r = await get('/artists/bezalel-collective');
  ok('profile works', r.s === 200 && r.j.artist.name === 'Bezalel Collective');
  ok('profile lists only active tracks of this artist', r.j.tracks.length === 1 && r.j.tracks[0].id === 't1');
  ok('AI label comes with each track', r.j.tracks[0].industryLabel === 'AI-Generated');
  ok('no private fields in profile', !/paypal|bank|secret|ownerUserId|u-bez/i.test(JSON.stringify(r.j)));

  const hidden = await get('/artists/ism'); const missing = await get('/artists/does-not-exist');
  ok('hidden ISM is 404', hidden.s === 404);
  ok('hidden looks exactly like missing', hidden.s === missing.s && JSON.stringify(hidden.j) === JSON.stringify(missing.j));
  ok('ISM songs never leak', !JSON.stringify(hidden.j).includes('ISM song'));
  ok('public but not featured is 404', (await get('/artists/public-not-featured')).s === 404);
  ok('featured but not public is 404', (await get('/artists/featured-not-public')).s === 404);
  ok('bad slug is 404', (await get('/artists/..%2Fetc')).s === 404 && (await get('/artists/UPPER_case!')).s === 404);
  ok('slug is case-insensitive', (await get('/artists/BEZALEL-COLLECTIVE')).s === 200);

  console.log('artists fails=', fails);
  srv.close(); process.exit(fails ? 1 : 0);
})();

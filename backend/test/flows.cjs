const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createHash, randomBytes } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const Redis = require('ioredis');
const { io } = require('socket.io-client');
const { test, after } = require('node:test');

const origin = process.env.PUBLIC_ORIGIN ?? 'http://localhost:4200';
const server = process.env.TEST_SERVER ?? 'http://127.0.0.1:3000';
if (process.env.TALKSPHERE_TEST_DATABASE !== 'disposable'
    || !/^(localhost|127\.0\.0\.1)$/.test(new URL(server).hostname)) {
  throw new Error('Use local services and a disposable database. Set TALKSPHERE_TEST_DATABASE=disposable.');
}
const db = new PrismaClient();
const redis = new Redis(process.env.REDIS_URL);
const sockets = [];
const memberIds = [];
const guestIds = [];
const sessionKeys = [];

after(async () => {
  sockets.forEach(socket => socket.close());
  const actorIds = [...memberIds, ...guestIds];
  if (actorIds.length) {
    const inScope = { in: actorIds };
    await db.$transaction([
      db.report.deleteMany({ where: { reporterId: inScope } }),
      db.block.deleteMany({ where: { ownerId: inScope } }),
      db.friendship.deleteMany({ where: { firstId: inScope } }),
      db.conversation.deleteMany({ where: { firstId: inScope } }),
      db.notification.deleteMany({ where: { ownerId: inScope } }),
      db.account.deleteMany({ where: { id: { in: memberIds } } }),
    ]);
  }
  if (sessionKeys.length) await redis.del(...sessionKeys);
  redis.disconnect();
  await db.$disconnect();
});

async function request(path, cookie, method = 'GET', body, allowedOrigin = origin) {
  const response = await fetch(server + '/api/' + path, {
    method, headers: { origin: allowedOrigin, 'x-talksphere': '1', 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let value;
  if (response.headers.get('content-type')?.includes('json')) value = await response.json();
  return { response, value, cookie: response.headers.get('set-cookie')?.split(';')[0] };
}

async function upload(room, cookie, data, text = '') {
  const body = new FormData();
  body.set('image', new Blob([data], { type: 'image/png' }), 'test.png');
  body.set('text', text);
  return fetch(server + '/api/chat/' + room + '/images', {
    method: 'POST', headers: { origin, 'x-talksphere': '1', cookie }, body,
  });
}

function event(socket, name) { return once(socket, name, { signal: AbortSignal.timeout(5000) }).then(([data]) => data); }

async function connect(cookie) {
  const socket = io(server, { transports: ['websocket'], forceNew: true, reconnection: false, extraHeaders: { origin, cookie } });
  sockets.push(socket);
  await Promise.race([event(socket, 'connect'), event(socket, 'connect_error').then(error => { throw error; })]);
  return socket;
}

async function send(socket, name, data = {}, ok = true) {
  const reply = await socket.timeout(5000).emitWithAck(name, data);
  assert.equal(reply.ok, ok, reply.error);
  return reply.data;
}

async function seedMember(name) {
  // An OAuth-independent fixture only. No application route can mint this session.
  const account = await db.account.create({
    data: { name, googleId: 'test-' + randomBytes(16).toString('hex'), adultAt: new Date() },
  });
  memberIds.push(account.id);
  const token = randomBytes(32).toString('base64url');
  const key = 'ts:session:' + createHash('sha256').update(token).digest('hex');
  sessionKeys.push(key);
  await redis.set(key, JSON.stringify({ actor: account.id, adult: true, kind: 'member' }), 'EX', 600);
  return { id: account.id, cookie: 'ts_session=' + token };
}

async function offerMatch(a, b, preference = null, channel = 'text') {
  const options = { mode: 'interests', interests: ['QA match'], preference, channel };
  assert.equal((await send(a, 'discover', options)).waiting, true);
  const first = event(a, 'match-offered');
  const second = event(b, 'match-offered');
  assert.equal((await send(b, 'discover', { ...options, preference: null })).waiting, false);
  const [offer, peerOffer] = await Promise.all([first, second]);
  assert.equal(offer.id, peerOffer.id);
  assert.equal(offer.channel, channel);
  return offer;
}

async function match(a, b, names, preference = null, channel = 'text', beforeAccept) {
  const offer = await offerMatch(a, b, preference, channel);
  await beforeAccept?.();
  const first = event(a, 'match');
  const second = event(b, 'match');
  let matched = false;
  first.then(() => { matched = true; }, () => {});
  await send(a, 'match-respond', { matchId: offer.id, accept: true });
  assert.equal(matched, false);
  await send(b, 'match-respond', { matchId: offer.id, accept: true });
  const [room, peer] = await Promise.all([first, second]);
  assert.equal(room.id, peer.id);
  if (names) {
    assert.equal(room.name, names[1]);
    assert.equal(peer.name, names[0]);
    for (const match of [room, peer]) {
      assert.equal('gender' in match, false);
      assert.equal('dateOfBirth' in match, false);
    }
  }
  return room;
}

test('guests match, chat and consent to audio without saving a conversation', async () => {
  const guest = { nickname: '  Alex  ', dateOfBirth: '1998-05-12' };
  const underageDob = new Date().toISOString().slice(0, 10);
  assert.equal((await request('auth/guest', '', 'POST', { adult: true })).response.status, 400);
  const underage = await request('auth/guest', '', 'POST', { ...guest, dateOfBirth: underageDob });
  assert.equal(underage.response.status, 400);
  assert.equal(underage.cookie, undefined);
  assert.equal((await request('auth/guest', '', 'POST', guest, 'https://invalid.example')).response.status, 403);
  const first = await request('auth/guest', '', 'POST', guest);
  const second = await request('auth/guest', '', 'POST', { ...guest, nickname: 'Mira', gender: 'female', avatar: 'female-sad' });
  assert.equal((await request('auth/guest', '', 'POST', { ...guest, avatar: 'unknown' })).response.status, 400);
  assert.equal(first.response.status, 201);
  assert.equal(second.response.status, 201);
  guestIds.push(first.value.actor, second.value.actor);
  assert.match(first.response.headers.get('set-cookie'), /HttpOnly/i);
  const key = 'ts:session:' + createHash('sha256').update(first.cookie.split('=')[1]).digest('hex');
  sessionKeys.push(key, 'ts:session:' + createHash('sha256').update(second.cookie.split('=')[1]).digest('hex'));
  const stored = await redis.get(key);
  assert.ok(stored);
  assert.ok(!stored.includes(guest.dateOfBirth) && !JSON.stringify(first.value).includes(guest.dateOfBirth));
  const restored = await request('auth/session', first.cookie);
  assert.deepEqual(restored.value.session.profile, { nickname: 'Alex', gender: null });
  const a = await connect(first.cookie);
  const b = await connect(second.cookie);
  const options = { mode: 'random', interests: [], preference: null };
  assert.equal((await send(a, 'discover', { ...options, channel: 'text' })).waiting, true);
  assert.equal((await send(b, 'discover', { ...options, channel: 'audio' })).waiting, true);
  await Promise.all([send(a, 'cancel-discovery'), send(b, 'cancel-discovery')]);
  const offer = await offerMatch(a, b);
  const skipped = event(a, 'match-closed');
  await send(b, 'match-respond', { matchId: offer.id, accept: false });
  assert.equal((await skipped).id, offer.id);
  await send(a, 'match-respond', { matchId: offer.id, accept: true }, false);
  const room = await match(a, b, ['Alex', 'Mira'], 'female');
  assert.equal(room.guest, true);
  assert.equal(room.avatarUrl, '/api/profile/avatars/female-sad');
  const delivery = event(b, 'message');
  const msg = await send(a, 'message', { roomId: room.id, text: 'guest message' });
  assert.equal((await delivery).id, msg.id);
  assert.equal(await db.message.count({ where: { senderId: first.value.actor } }), 0);
  assert.equal(await db.conversation.count({ where: { id: room.id } }), 0);
  assert.equal((await request('conversations', first.cookie)).response.status, 401);
  await send(a, 'call-request', { roomId: room.id, kind: 'video' }, false);
  const incoming = event(b, 'call-incoming');
  const call = await send(a, 'call-request', { roomId: room.id, kind: 'audio' });
  assert.equal((await incoming).id, call.id);
  await send(a, 'call-signal', { callId: call.id, signal: { type: 'offer', sdp: 'premature' } }, false);
  await send(a, 'call-respond', { callId: call.id, accepted: true }, false);
  const ready = event(a, 'call-ready');
  await send(b, 'call-respond', { callId: call.id, accepted: true });
  assert.equal((await ready).id, call.id);
  const signal = event(b, 'call-signal');
  await send(a, 'call-signal', { callId: call.id, signal: { type: 'offer', sdp: 'signaling fixture' } });
  assert.equal((await signal).signal.type, 'offer');
  const guestLeft = event(b, 'guest-ended');
  await send(a, 'leave-guest');
  assert.equal((await guestLeft).roomId, room.id);
  const autoAudio = event(a, 'call-ready');
  const rematch = await match(a, b, ['Alex', 'Mira'], null, 'audio');
  const readyCall = await autoAudio;
  assert.equal(readyCall.roomId, rematch.id);
  assert.equal(readyCall.kind, 'audio');
  assert.equal(readyCall.canVideo, false);
  const ended = event(b, 'guest-ended');
  await request('auth/logout', first.cookie, 'POST', {});
  assert.equal((await ended).roomId, rematch.id);
  await send(b, 'message', { roomId: rematch.id, text: 'after logout' }, false);
  b.close();
});

test('members can save profiles and chat, accept friendship, delete, report, and block', async () => {
  const first = await seedMember('First');
  const second = await seedMember('Second');
  const outsider = await seedMember('Outsider');
  const a = await connect(first.cookie);
  const b = await connect(second.cookie);
  await send(a, 'discover', { mode: 'random', interests: [], channel: 'text' }, false);
  const profile = await request('profile', first.cookie, 'PATCH', { name: 'First', gender: 'female', interests: ['FILM', 'film'] });
  assert.deepEqual(profile.value.interests, ['film']);
  const validPng = await require('sharp')({
    create: { width: 4, height: 4, channels: 3, background: '#572ea3' },
  }).png().toBuffer();
  const avatar = await request('profile/avatar', first.cookie, 'PUT', { base64: validPng.toString('base64') });
  assert.equal(avatar.response.status, 200, JSON.stringify(avatar.value));
  assert.equal(avatar.value.hasAvatar, true);
  const catalog = await request('profile/avatars', second.cookie);
  const publicCatalog = await request('profile/avatars', '');
  assert.equal(publicCatalog.response.status, 200);
  assert.deepEqual(publicCatalog.value, catalog.value);
  for (const group of ['male', 'female']) {
    assert.equal(catalog.value.filter(option => option.group === group).length, 10);
  }
  assert.equal(new Set(catalog.value.map(option => option.id)).size, 20);
  assert.equal((await request('profile/avatar', second.cookie, 'PUT', { preset: 'invalid' })).response.status, 400);
  assert.equal((await request('profile', second.cookie)).value.hasAvatar, false);
  const preset = catalog.value[0];
  const preview = await request(preset.url.replace('/api/', ''), second.cookie);
  const selection = await request('profile/avatar', second.cookie, 'PUT', { preset: preset.id });
  assert.equal(selection.value.hasAvatar, true);
  const savedPicture = await request('people/' + second.id + '/avatar', second.cookie);
  assert.equal(savedPicture.response.headers.get('content-type'), 'image/webp');
  assert.deepEqual(await savedPicture.response.bytes(), await preview.response.bytes());

  const room = await match(a, b);
  assert.equal(room.guest, false);
  assert.equal((await request('people/' + first.id + '/avatar', second.cookie)).response.headers.get('content-type'), 'image/webp');
  assert.equal((await request('people/' + first.id + '/avatar', outsider.cookie)).response.status, 404);
  assert.ok([400, 413].includes((await upload(room.id, first.cookie, Buffer.alloc(5_000_000))).status));
  assert.equal((await upload(room.id, first.cookie, Buffer.from('invalid image'))).status, 400);
  const attachmentEvent = event(b, 'message');
  const uploaded = await upload(room.id, first.cookie, validPng, 'Photo test');
  assert.equal(uploaded.status, 201);
  const imageMessage = await uploaded.json();
  assert.equal((await attachmentEvent).imageUrl, imageMessage.imageUrl);
  const imagePath = imageMessage.imageUrl.slice(5);
  assert.equal((await request(imagePath, second.cookie)).response.headers.get('content-type'), 'image/webp');
  assert.equal((await request(imagePath, outsider.cookie)).response.status, 404);
  assert.equal((await request('conversations/' + room.id + '/messages', second.cookie)).value[0].imageUrl, imageMessage.imageUrl);
  assert.equal((await request('conversations/' + room.id + '/messages/' + imageMessage.id, first.cookie, 'DELETE')).response.status, 200);
  assert.equal((await request(imagePath, second.cookie)).response.status, 404);
  const incoming = event(b, 'call-incoming');
  const { id: callId } = await send(a, 'call-request', { roomId: room.id, kind: 'audio' });
  await incoming;
  await send(b, 'call-respond', { callId, accepted: true });
  for (const accepted of [false, true]) {
    const pending = event(b, 'call-upgrade-pending');
    await send(a, 'call-upgrade', { callId });
    const { upgradeId } = await pending;
    await send(a, 'call-upgrade-respond', { callId, upgradeId, accepted: true }, false);
    const result = event(a, 'call-upgrade-result');
    await send(b, 'call-upgrade-respond', { callId, upgradeId, accepted });
    assert.equal((await result).result, accepted ? 'accepted' : 'declined');
  }
  const camera = event(b, 'call-camera');
  await send(a, 'call-camera', { callId, enabled: true });
  assert.equal((await camera).enabled, true);
  await send(a, 'call-end', { callId });
  const message = await send(a, 'message', { roomId: room.id, text: 'persistent message' });
  const archived = await db.conversation.create({ data: {
    firstId: [first.id, outsider.id].sort()[0], secondId: [first.id, outsider.id].sort()[1],
  } });
  await db.message.create({ data: {
    roomId: archived.id, senderId: outsider.id, text: 'older message', createdAt: new Date('2020-01-01T00:00:00Z'),
  } });
  const inbox = (await request('conversations', first.cookie)).value;
  assert.equal(inbox[0].id, room.id);
  assert.equal(inbox[0].avatarUrl, '/api/people/' + second.id + '/avatar');
  assert.deepEqual(inbox[0].lastMessage, { text: message.text, senderId: first.id, createdAt: message.createdAt });
  assert.equal(inbox[1].lastMessage.text, 'older message');
  assert.equal((await request('conversations/' + room.id + '/history', second.cookie, 'DELETE')).response.status, 200);
  assert.equal((await request('conversations', second.cookie)).value[0].lastMessage, null);
  assert.equal((await request('conversations', first.cookie)).value[0].lastMessage.text, message.text);
  const newMessage = await send(a, 'message', { roomId: room.id, text: 'after clear' });
  const refreshed = (await request('conversations', second.cookie)).value;
  assert.equal(refreshed[0].lastMessage.text, newMessage.text);
  b.close();
  assert.equal((await request('conversations/' + room.id + '/messages', outsider.cookie)).response.status, 404);
  assert.equal((await request('conversations/' + room.id + '/messages', second.cookie)).value[0].id, newMessage.id);
  assert.equal((await request('conversations/' + room.id + '/messages/' + message.id, second.cookie, 'DELETE')).response.status, 404);
  const cancellation = await request('friends/' + second.id + '?action=cancel', first.cookie, 'DELETE');
  assert.equal(cancellation.response.status, 404);
  assert.equal((await request('friends/' + second.id, first.cookie, 'POST', {})).value.created, true);
  assert.equal((await request('friends/' + second.id, first.cookie, 'POST', {})).value.created, false);
  assert.equal((await request('friends/' + second.id, first.cookie, 'PATCH')).response.status, 404);
  assert.equal((await request('friends/' + first.id, second.cookie, 'PATCH')).response.status, 200);
  assert.equal((await request('friends/' + second.id + '?action=cancel', first.cookie, 'DELETE')).response.status, 404);
  assert.equal((await request('friends', first.cookie)).value[0].accepted, true);
  assert.equal((await request('friends', first.cookie)).value[0].conversationId, room.id);
  assert.equal((await request('friends', second.cookie)).value[0].avatarUrl, '/api/people/' + first.id + '/avatar');
  assert.ok((await request('notifications', second.cookie)).value.some(notice => notice.text.includes('friend request')));
  const deleted = await request('conversations/' + room.id + '/messages/' + message.id, first.cookie, 'DELETE');
  assert.equal(deleted.response.status, 200);
  assert.equal(await db.message.count({ where: { id: message.id } }), 0);
  const report = await send(a, 'report', { roomId: room.id, reason: 'spam', details: 'QA report' });
  assert.equal((await db.report.findUnique({ where: { id: report.id } })).targetId, second.id);
  await send(a, 'block', { roomId: room.id });
  assert.equal((await request('conversations/' + room.id + '/messages', second.cookie)).response.status, 403);
  assert.equal((await request('friends', second.cookie)).value.length, 0);
  assert.deepEqual((await request('conversations', second.cookie)).value, []);
  assert.equal((await request('blocks/' + second.id, first.cookie, 'DELETE')).response.status, 200);
});

test('members and guests share discovery without creating saved conversations', async () => {
  const member = await seedMember('Member');
  assert.equal((await request('profile/avatar', member.cookie, 'PUT', { preset: 'moon' })).response.status, 200);
  const guest = await request('auth/guest', '', 'POST', {
    nickname: 'Guest', dateOfBirth: '1998-05-12', avatar: 'wave',
  });
  assert.equal(guest.response.status, 201);
  guestIds.push(guest.value.actor);
  sessionKeys.push('ts:session:' + createHash('sha256').update(guest.cookie.split('=')[1]).digest('hex'));
  const a = await connect(member.cookie);
  const b = await connect(guest.cookie);
  const guestOffer = event(b, 'match-offered');
  const pendingMatch = match(a, b, ['Member', 'Guest'], null, 'text', async () => {
    const offer = await guestOffer;
    const path = offer.avatarUrl.slice(5);
    assert.equal((await request(path, guest.cookie)).response.headers.get('content-type'), 'image/webp');
    assert.notEqual((await request(path, '')).response.status, 200);
  });
  const room = await pendingMatch;
  assert.equal(room.guest, true);
  assert.equal(room.avatarUrl, '/api/profile/avatars/wave?v=2');
  assert.equal((await request('chat/' + room.id + '/avatar', guest.cookie)).response.headers.get('content-type'), 'image/webp');
  const png = await require('sharp')({ create: { width: 5, height: 5, channels: 3, background: '#567bc3' } }).png().toBuffer();
  const temporary = await upload(room.id, guest.cookie, png);
  assert.equal(temporary.status, 201);
  const temporaryPath = (await temporary.json()).imageUrl.slice(5);
  assert.equal((await request(temporaryPath, member.cookie)).response.status, 200);
  await send(a, 'message', { roomId: room.id, text: 'Member text' });
  await send(b, 'message', { roomId: room.id, text: 'Guest text' });
  assert.equal(await db.conversation.count({ where: { id: room.id } }), 0);
  assert.equal(await db.message.count({ where: { roomId: room.id } }), 0);
  assert.deepEqual((await request('conversations', member.cookie)).value, []);
  assert.equal((await request('friends/' + guest.value.actor, member.cookie, 'POST', {})).response.status, 404);
  await send(a, 'call-request', { roomId: room.id, kind: 'video' }, false);
  const incoming = event(b, 'call-incoming');
  const call = await send(a, 'call-request', { roomId: room.id, kind: 'audio' });
  assert.equal((await incoming).canVideo, false);
  await send(b, 'call-respond', { callId: call.id, accepted: true });
  await send(a, 'call-upgrade', { callId: call.id }, false);
  const ended = event(a, 'guest-ended');
  await send(b, 'block', { roomId: room.id });
  assert.equal((await ended).roomId, room.id);
  await send(a, 'message', { roomId: room.id, text: 'Closed' }, false);
  assert.notEqual((await request(temporaryPath, member.cookie)).response.status, 200);
  const options = { mode: 'random', interests: [], preference: null, channel: 'text' };
  assert.equal((await send(b, 'discover', options)).waiting, true);
  assert.equal((await send(a, 'discover', options)).waiting, true);
  await send(b, 'cancel-discovery');
  await send(a, 'cancel-discovery');
});

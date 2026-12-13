const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { io: makeClient } = require('socket.io-client');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'secure-connect-test-'));
process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex');
process.env.DATABASE_MODE = 'file';
process.env.DATA_FILE = path.join(tmp, 'db.json');
const { createApplication } = require('../server');
let application, base;

async function request(route, method = 'GET', body, token) {
  const response = await fetch(base + route, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  return { status: response.status, body: await response.json() };
}
const authBody = (username, email) => ({ username, email, password: 'sTr0ngTestPass!2026' });
async function signup(username, email) { return request('/api/auth/signup', 'POST', authBody(username, email)); }
function onceEvent(socket, event, timeout = 2500) {
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), timeout);
    socket.once(event, data => { clearTimeout(id); resolve(data); });
  });
}
function emitAck(socket, event, payload) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Ack timeout')), 2500);
    socket.emit(event, payload, result => { clearTimeout(timer); resolve(result); });
  });
}

after(async () => {
  if (application) await application.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});
test('Lab 4 full API and Socket.IO integration', async t => {
  application = await createApplication();
  await new Promise(resolve => application.server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${application.server.address().port}`;
  let aliceToken, bobToken, aliceId, noteId;
  await t.test('health check and static frontend', async () => {
    const health = await request('/api/health');
    assert.equal(health.status, 200); assert.equal(health.body.status, 'ok');
    const html = await fetch(base); assert.equal(html.status, 200); assert.match(await html.text(), /SecureConnect/);
  });
  await t.test('signup, validation, duplicate handling, login and JWT', async () => {
    assert.equal((await signup('a', 'bad@example.com')).status, 400);
    assert.equal((await signup('Alice Doe', 'alice@example.com')).status, 201);
    assert.equal((await signup('Alice Doe', 'alice@example.com')).status, 409);
    const alice = await request('/api/auth/login', 'POST', { email: 'alice@example.com', password: 'sTr0ngTestPass!2026' });
    assert.equal(alice.status, 200); aliceToken = alice.body.token; aliceId = alice.body.user.id;
    assert.ok(aliceToken); assert.equal(alice.body.user.role, 'user');
    assert.ok(!('passwordHash' in alice.body.user));
    assert.equal((await request('/api/auth/login', 'POST', { email: 'alice@example.com', password: 'wrong' })).status, 401);
    assert.equal((await request('/api/auth/me')).status, 401);
    assert.equal((await request('/api/auth/me', 'GET', undefined, 'not-a-token')).status, 401);
    assert.equal((await request('/api/auth/me', 'GET', undefined, aliceToken)).body.user.email, 'alice@example.com');
    const bob = await signup('Bob Green', 'bob@example.com');
    assert.equal(bob.status, 201); bobToken = bob.body.token;
  });
  await t.test('personal notes CRUD with per-user ownership checks', async () => {
    assert.equal((await request('/api/notes', 'GET')).status, 401);
    const bad = await request('/api/notes', 'POST', { title: '' }, aliceToken);
    assert.equal(bad.status, 400);
    const created = await request('/api/notes', 'POST', { title: 'First note', content: 'Private to Alice.' }, aliceToken);
    assert.equal(created.status, 201); noteId = created.body.note.id;
    assert.equal((await request('/api/notes', 'GET', undefined, aliceToken)).body.notes.length, 1);
    assert.equal((await request('/api/notes', 'GET', undefined, bobToken)).body.notes.length, 0);
    assert.equal((await request(`/api/notes/${noteId}`, 'GET', undefined, bobToken)).status, 404);
    assert.equal((await request(`/api/notes/${noteId}`, 'PUT', { title: 'Hacked', content: '' }, bobToken)).status, 404);
    assert.equal((await request(`/api/notes/${noteId}`, 'DELETE', undefined, bobToken)).status, 404);
    const updated = await request(`/api/notes/${noteId}`, 'PUT', { title: 'Updated note', content: 'Changed safely' }, aliceToken);
    assert.equal(updated.status, 200); assert.equal(updated.body.note.title, 'Updated note');
    assert.equal((await request(`/api/notes/${noteId}`, 'DELETE', undefined, aliceToken)).status, 200);
    assert.equal((await request(`/api/notes/${noteId}`, 'GET', undefined, aliceToken)).status, 404);
  });
  await t.test('admin-only access and no password/hash exposure', async () => {
    assert.equal((await request('/api/admin/stats', 'GET', undefined, aliceToken)).status, 403);
    assert.equal((await request('/api/admin/users', 'GET', undefined, bobToken)).status, 403);
    await application.store.promoteUser('alice@example.com');
    const stats = await request('/api/admin/stats', 'GET', undefined, aliceToken);
    assert.equal(stats.status, 200); assert.equal(stats.body.stats.users, 2);
    const users = await request('/api/admin/users', 'GET', undefined, aliceToken);
    assert.equal(users.status, 200); assert.equal(users.body.users.length, 2);
    assert.ok(users.body.users.every(u => !('passwordHash' in u)));
    assert.equal((await request('/api/auth/me', 'GET', undefined, aliceToken)).body.user.role, 'admin');
  });
  await t.test('Socket.IO auth, channel joining, messages and persisted history', async () => {
    const badSocket = makeClient(base, { auth: { token: 'bad' }, reconnection: false });
    await onceEvent(badSocket, 'connect_error'); badSocket.disconnect();
    const a = makeClient(base, { auth: { token: aliceToken }, reconnection: false });
    const b = makeClient(base, { auth: { token: bobToken }, reconnection: false });
    try {
      await Promise.all([onceEvent(a, 'connect'), onceEvent(b, 'connect')]);
      assert.equal((await emitAck(a, 'room:join', 'general')).ok, true);
      assert.equal((await emitAck(b, 'room:join', 'general')).ok, true);
      assert.equal((await emitAck(a, 'room:join', 'nonexistent')).ok, false);
      const incoming = onceEvent(b, 'chat:new');
      const ack = await emitAck(a, 'chat:send', { room: 'general', text: 'Hello, Lab 4!' });
      assert.equal(ack.ok, true);
      const message = await incoming;
      assert.equal(message.text, 'Hello, Lab 4!'); assert.equal(message.authorId, aliceId);
      const history = await request('/api/chat/history?room=general', 'GET', undefined, bobToken);
      assert.equal(history.status, 200);
      assert.equal(history.body.messages.at(-1).text, 'Hello, Lab 4!');
      assert.equal((await request('/api/chat/history?room=invalid', 'GET', undefined, bobToken)).status, 400);
    } finally { a.disconnect(); b.disconnect(); }
  });
});

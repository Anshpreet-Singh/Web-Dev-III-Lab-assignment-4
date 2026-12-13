const http = require('node:http');
const path = require('node:path');
const express = require('express');
const bcrypt = require('bcrypt');
const { Server } = require('socket.io');
const config = require('./src/config');
const { createStore } = require('./src/store');
const { publicUser, signToken, verifyToken, auth, requireRole, isValidEmail, rooms } = require('./src/security');
const bus = require('./src/events');

function validateNote(body) {
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  const content = typeof body?.content === 'string' ? body.content.trim() : '';
  if (!title || title.length > 100) return { error: 'Title must be between 1 and 100 characters.' };
  if (content.length > 5000) return { error: 'Content must be 5000 characters or less.' };
  return { title, content };
}

async function createApplication() {
  const store = createStore();
  await store.init();
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server, { maxHttpBufferSize: 10000, cors: { origin: false } });
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
    next();
  });
  app.use(express.json({ limit: '20kb' }));
  const protectedRoute = auth(store);

  // Educational in-memory rate limit; resets when the server restarts.
  const attempts = new Map();
  function authRateLimit(req, res, next) {
    const now = Date.now();
    const key = req.ip;
    const hits = (attempts.get(key) || []).filter(t => now - t < 15 * 60 * 1000);
    hits.push(now); attempts.set(key, hits);
    if (hits.length > 30) return res.status(429).json({ message: 'Too many auth attempts. Retry later.' });
    next();
  }
  app.get('/api/health', (req, res) => res.json({ status: 'ok', database: config.databaseMode, timestamp: new Date().toISOString() }));

  app.post('/api/auth/signup', authRateLimit, async (req, res, next) => {
    try {
      const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = req.body?.password;
      if (username.length < 3 || username.length > 32 || !/^[\p{L}\p{N}_ .-]+$/u.test(username))
        return res.status(400).json({ message: 'Username must contain 3–32 letters, numbers, spaces, or ._-' });
      if (!isValidEmail(email)) return res.status(400).json({ message: 'Enter a valid email address.' });
      if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password, 'utf8') > 72)
        return res.status(400).json({ message: 'Password must be at least 8 characters and at most 72 UTF-8 bytes.' });
      if (await store.findUserByEmail(email)) return res.status(409).json({ message: 'Email is already registered.' });
      const passwordHash = await bcrypt.hash(password, 12);
      const user = await store.createUser({ username, email, passwordHash });
      bus.emit('user:registered', { username: user.username });
      res.status(201).json({ message: 'User registered successfully.', user: publicUser(user), token: signToken(user) });
    } catch (err) { next(err); }
  });

  app.post('/api/auth/login', authRateLimit, async (req, res, next) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = req.body?.password;
      if (!isValidEmail(email) || typeof password !== 'string') return res.status(400).json({ message: 'Email and password are required.' });
      const user = await store.findUserByEmail(email);
      if (!user || !(await bcrypt.compare(password, user.passwordHash))) return res.status(401).json({ message: 'Incorrect email or password.' });
      bus.emit('auth:login', { username: user.username });
      res.json({ message: 'Login successful.', user: publicUser(user), token: signToken(user) });
    } catch (err) { next(err); }
  });
  app.get('/api/auth/me', protectedRoute, (req, res) => res.json({ user: publicUser(req.user) }));

  app.get('/api/notes', protectedRoute, async (req, res, next) => {
    try { res.json({ notes: await store.listNotes(req.user.id) }); } catch (e) { next(e); }
  });
  app.get('/api/notes/:id', protectedRoute, async (req, res, next) => {
    try {
      const note = await store.getNote(req.params.id);
      if (!note || note.ownerId !== req.user.id) return res.status(404).json({ message: 'Note not found.' });
      res.json({ note });
    } catch (e) { next(e); }
  });
  app.post('/api/notes', protectedRoute, async (req, res, next) => {
    try {
      const data = validateNote(req.body);
      if (data.error) return res.status(400).json({ message: data.error });
      const note = await store.createNote(req.user.id, data.title, data.content);
      bus.emit('note:created', { username: req.user.username, noteId: note.id });
      res.status(201).json({ message: 'Note created.', note });
    } catch (e) { next(e); }
  });
  app.put('/api/notes/:id', protectedRoute, async (req, res, next) => {
    try {
      const data = validateNote(req.body);
      if (data.error) return res.status(400).json({ message: data.error });
      const note = await store.updateNote(req.params.id, req.user.id, data.title, data.content);
      if (!note) return res.status(404).json({ message: 'Note not found.' });
      bus.emit('note:updated', { username: req.user.username, noteId: note.id });
      res.json({ message: 'Note updated.', note });
    } catch (e) { next(e); }
  });
  app.delete('/api/notes/:id', protectedRoute, async (req, res, next) => {
    try {
      const deleted = await store.deleteNote(req.params.id, req.user.id);
      if (!deleted) return res.status(404).json({ message: 'Note not found.' });
      bus.emit('note:deleted', { username: req.user.username, noteId: req.params.id });
      res.json({ message: 'Note deleted.' });
    } catch (e) { next(e); }
  });

  app.get('/api/chat/history', protectedRoute, async (req, res, next) => {
    try {
      const room = req.query.room || 'general';
      if (!rooms.includes(room)) return res.status(400).json({ message: 'Unknown chat room.' });
      res.json({ room, messages: await store.listMessages(room, 50) });
    } catch (e) { next(e); }
  });
  app.get('/api/admin/stats', protectedRoute, requireRole('admin'), async (req, res, next) => {
    try { res.json({ stats: await store.stats() }); } catch (e) { next(e); }
  });
  app.get('/api/admin/users', protectedRoute, requireRole('admin'), async (req, res, next) => {
    try { res.json({ users: await store.listUsers() }); } catch (e) { next(e); }
  });

  io.use(async (socket, next) => {
    try {
      const user = await verifyToken(socket.handshake.auth?.token, store);
      socket.data.user = publicUser(user);
      next();
    } catch { next(new Error('Unauthorized socket: log in first.')); }
  });
  io.on('connection', socket => {
    const user = socket.data.user;
    console.log(`[SOCKET] ${user.username} connected (${socket.id})`);
    let lastSent = 0;
    const sendPresence = room => io.to(room).emit('chat:presence', { room, count: io.sockets.adapter.rooms.get(room)?.size || 0 });
    socket.on('room:join', (room, ack = () => {}) => {
      if (!rooms.includes(room)) return ack({ ok: false, message: 'Unknown room.' });
      for (const joined of rooms) if (socket.rooms.has(joined)) { socket.leave(joined); sendPresence(joined); }
      socket.join(room);
      ack({ ok: true, room });
      sendPresence(room);
      console.log(`[SOCKET] ${user.username} joined #${room}`);
    });
    socket.on('chat:send', async (payload, ack = () => {}) => {
      try {
        const room = typeof payload?.room === 'string' ? payload.room : '';
        const text = typeof payload?.text === 'string' ? payload.text.trim() : '';
        if (!rooms.includes(room) || !socket.rooms.has(room)) return ack({ ok: false, message: 'Join the room before sending.' });
        if (!text || text.length > 1000) return ack({ ok: false, message: 'Message must contain 1–1000 characters.' });
        if (Date.now() - lastSent < 350) return ack({ ok: false, message: 'Please slow down.' });
        lastSent = Date.now();
        const message = await store.addMessage(room, user, text);
        io.to(room).emit('chat:new', message);
        bus.emit('chat:message', { room, username: user.username, text });
        ack({ ok: true, id: message.id });
      } catch { ack({ ok: false, message: 'Could not send message.' }); }
    });
    socket.on('chat:typing', room => {
      if (rooms.includes(room) && socket.rooms.has(room)) socket.to(room).emit('chat:typing', { room, username: user.username });
    });
    socket.on('disconnecting', () => { for (const room of rooms) if (socket.rooms.has(room)) setImmediate(() => sendPresence(room)); });
  });

  app.use('/api', (req, res) => res.status(404).json({ message: 'API endpoint not found.' }));
  app.use(express.static(path.join(__dirname, 'public')));
  app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
  app.use((err, req, res, next) => {
    console.error('[ERROR]', err.message);
    res.status(err.status || (err.type === 'entity.too.large' ? 413 : 500)).json({ message: err.status ? err.message : 'An unexpected server error occurred.' });
  });
  return { app, server, io, store, close: async () => { await new Promise(resolve => io.close(resolve)); await store.close(); } };
}
if (require.main === module) {
  createApplication().then(({ server }) => {
    server.listen(config.port, () => {
      console.log(`\nSecure Connect listening on http://localhost:${config.port}`);
      console.log(`Database mode: ${config.databaseMode}`);
      console.log('Press Ctrl+C to stop.\n');
    });
  }).catch(err => {
    console.error('Failed to start:', err.message);
    if (config.databaseMode === 'mongodb') console.error('Check MONGODB_URI and ensure the MongoDB server is running.');
    process.exitCode = 1;
  });
}
module.exports = { createApplication };

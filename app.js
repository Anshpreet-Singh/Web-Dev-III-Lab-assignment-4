'use strict';
const $ = (id) => document.getElementById(id);
const state = { token: sessionStorage.getItem('secureConnectToken'), user: null, notes: [], socket: null, room: 'general', editing: null, currentPage: 'overview' };
const roomDescriptions = { general: 'A space for everyday conversations', development: 'Talk projects, ideas and code', random: 'For anything and everything' };
let toastTimer, typingTimer;

function toast(message, error = false) {
  const node = $('toast'); node.textContent = message; node.classList.toggle('error', error);
  node.classList.add('visible'); clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('visible'), 3500);
}
async function api(endpoint, options = {}) {
  const headers = { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}), ...options.headers };
  let response;
  try { response = await fetch(endpoint, { ...options, headers }); }
  catch { throw new Error('Cannot reach the server. Make sure npm start is running.'); }
  const result = await response.json().catch(() => ({}));
  if (response.status === 401 && !endpoint.endsWith('/login') && !endpoint.endsWith('/signup')) { logout(false); throw new Error('Session expired. Please sign in again.'); }
  if (!response.ok) throw new Error(result.message || `Request failed (${response.status})`);
  return result;
}
function setAuthMode(mode) {
  const signup = mode === 'signup';
  $('tab-signup').classList.toggle('active', signup); $('tab-login').classList.toggle('active', !signup);
  $('tab-signup').setAttribute('aria-selected', String(signup)); $('tab-login').setAttribute('aria-selected', String(!signup));
  $('username-field').classList.toggle('hidden', !signup);
  $('auth-title').textContent = signup ? 'Create something great.' : 'Good to have you back.';
  $('auth-subtitle').textContent = signup ? 'Your secure workspace is just one step away.' : 'Sign in to pick up right where you left off.';
  $('auth-submit').innerHTML = signup ? 'Create account <span>→</span>' : 'Sign in <span>→</span>';
  $('password-hint').textContent = signup ? 'At least 8 characters' : 'Use your account password';
  $('auth-password').setAttribute('autocomplete', signup ? 'new-password' : 'current-password');
  $('auth-password').setAttribute('minlength', signup ? '8' : '1');
  $('auth-username').required = signup;
  $('auth-error').classList.add('hidden'); $('auth-form').dataset.mode = mode;
}
function displayUser(user) {
  state.user = user;
  const firstName = user.username.split(' ')[0]; const initial = user.username[0].toUpperCase();
  $('greeting-name').textContent = firstName;
  $('sidebar-username').textContent = user.username;
  $('sidebar-role').textContent = user.role === 'admin' ? 'Administrator' : 'Member';
  $('user-avatar').textContent = initial; $('header-avatar').textContent = initial;
  $('admin-nav').classList.toggle('hidden', user.role !== 'admin');
  $('today-date').textContent = new Intl.DateTimeFormat('en', { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date());
}
async function showWorkspace(user, token) {
  if (token) { state.token = token; sessionStorage.setItem('secureConnectToken', token); }
  displayUser(user); $('auth-screen').classList.add('hidden'); $('workspace').classList.remove('hidden');
  navigate('overview'); connectSocket();
  try { await refreshNotes(); } catch (err) { toast(err.message, true); }
}
function logout(notify = true) {
  sessionStorage.removeItem('secureConnectToken'); state.token = null; state.user = null;
  state.notes = []; state.editing = null;
  if (state.socket) { state.socket.disconnect(); state.socket = null; }
  $('workspace').classList.add('hidden'); $('auth-screen').classList.remove('hidden');
  $('auth-password').value = ''; $('auth-error').classList.add('hidden');
  setAuthMode('login'); if (notify) toast('Signed out successfully.');
}
function navigate(page) {
  if (page === 'admin' && state.user?.role !== 'admin') { toast('Admin access required.', true); return; }
  state.currentPage = page;
  document.querySelectorAll('.page').forEach(el => el.classList.toggle('active', el.id === `page-${page}`));
  document.querySelectorAll('.nav-link').forEach(el => el.classList.toggle('active', el.dataset.page === page));
  $('current-page-label').textContent = ({ overview: 'Overview', notes: 'My notes', chat: 'Live chat', admin: 'Admin panel' })[page];
  if (page === 'chat') loadRoom(state.room);
  if (page === 'admin') loadAdmin();
}
function dateShort(timestamp) { return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(new Date(timestamp)); }
function timeShort(timestamp) { return new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(new Date(timestamp)); }
const make = (tag, cls, content) => { const node = document.createElement(tag); if (cls) node.className = cls; if (content !== undefined) node.textContent = content; return node; };

async function refreshNotes() {
  const result = await api('/api/notes'); state.notes = result.notes;
  $('stat-notes').textContent = state.notes.length; $('notes-menu-count').textContent = state.notes.length;
  $('notes-count-label').textContent = `${state.notes.length} ${state.notes.length === 1 ? 'note' : 'notes'}`;
  renderNotes(); renderRecentNotes();
}
function renderRecentNotes() {
  const target = $('recent-notes'); target.replaceChildren();
  if (!state.notes.length) { const hint = make('p', 'muted', 'No notes yet. Create your first one!'); target.append(hint); return; }
  for (const note of state.notes.slice(0, 3)) {
    const btn = make('button', 'recent-note'); btn.type = 'button';
    const icon = make('span', 'recent-icon', '▤'); const mid = make('span'); mid.append(make('strong', '', note.title), make('small', '', `Edited ${dateShort(note.updatedAt)}`));
    btn.append(icon, mid, make('b', '', '→')); btn.addEventListener('click', () => openNote(note)); target.append(btn);
  }
}
function renderNotes() {
  const list = $('notes-grid'); const query = $('notes-search').value.trim().toLowerCase();
  const found = state.notes.filter(n => n.title.toLowerCase().includes(query) || n.content.toLowerCase().includes(query));
  list.replaceChildren();
  if (!found.length) {
    const empty = make('div', 'empty-state'); empty.append(make('div', 'empty-illustration', '▤'), make('h3', '', query ? 'No matches found' : 'Your notebook starts here'), make('p', '', query ? 'Try searching for something else.' : 'Capture an idea, a reminder, or a plan.'));
    if (!query) { const btn = make('button', 'primary-btn', '+ Create a note'); btn.addEventListener('click', () => openNote()); empty.append(btn); }
    list.append(empty); return;
  }
  for (const note of found) {
    const btn = make('button', 'note-card'); btn.type = 'button';
    const top = make('div', 'note-card-top'); top.append(make('span', 'note-card-symbol', '▤'), make('span', 'note-card-date', dateShort(note.updatedAt)));
    btn.append(top, make('h3', '', note.title), make('p', '', note.content || 'No additional details yet.'), make('span', 'note-card-footer', 'OPEN NOTE →'));
    btn.addEventListener('click', () => openNote(note)); list.append(btn);
  }
}
function openNote(note = null) {
  state.editing = note?.id || null;
  $('note-dialog-title').textContent = note ? 'Edit your note' : 'Create a new note';
  $('note-title').value = note?.title || ''; $('note-content').value = note?.content || '';
  $('delete-note-btn').classList.toggle('hidden', !note);
  $('note-dialog').showModal(); $('note-title').focus();
}
async function saveNote(e) {
  e.preventDefault();
  const title = $('note-title').value.trim(), content = $('note-content').value.trim();
  if (!title) return toast('Please add a title.', true);
  const editing = !!state.editing; const btn = $('save-note-btn'); btn.disabled = true;
  try {
    await api(editing ? `/api/notes/${state.editing}` : '/api/notes', { method: editing ? 'PUT' : 'POST', body: JSON.stringify({ title, content }) });
    $('note-dialog').close(); await refreshNotes(); toast(editing ? 'Note updated.' : 'Your note has been created.');
  } catch (err) { toast(err.message, true); } finally { btn.disabled = false; }
}
async function deleteNote() {
  if (!state.editing || !window.confirm('Delete this note permanently?')) return;
  try { await api(`/api/notes/${state.editing}`, { method: 'DELETE' }); $('note-dialog').close(); await refreshNotes(); toast('Note deleted.'); }
  catch (err) { toast(err.message, true); }
}

function connectSocket() {
  if (state.socket) state.socket.disconnect();
  const socket = io({ auth: { token: state.token }, reconnectionAttempts: 5 }); state.socket = socket;
  socket.on('connect', () => {
    $('socket-status').replaceChildren(make('span', 'status-dot')); $('socket-status').append(' Connected');
    socket.emit('room:join', state.room, ack => { if (!ack?.ok) toast('Unable to join chat.', true); });
  });
  socket.on('disconnect', () => {
    $('socket-status').replaceChildren(make('span', 'status-dot amber')); $('socket-status').append(' Reconnecting...');
    $('online-count').textContent = 'Offline';
  });
  socket.on('connect_error', error => {
    $('socket-status').replaceChildren(make('span', 'status-dot amber')); $('socket-status').append(' Connection error');
    if (/Unauthorized/i.test(error.message)) logout(false);
  });
  socket.on('chat:new', message => { if (state.room === message.room) appendMessage(message); });
  socket.on('chat:presence', data => { if (data.room === state.room) $('online-count').textContent = `${data.count} online`; });
  socket.on('chat:typing', data => {
    if (data.room !== state.room || data.username === state.user?.username) return;
    $('typing-label').textContent = `${data.username} is typing...`;
    clearTimeout(typingTimer); typingTimer = setTimeout(() => $('typing-label').textContent = '', 1400);
  });
}
async function loadRoom(room) {
  state.room = room;
  document.querySelectorAll('.room-link').forEach(el => el.classList.toggle('active', el.dataset.room === room));
  $('chat-room-title').textContent = room; $('chat-room-desc').textContent = roomDescriptions[room];
  $('chat-input').placeholder = `Message #${room}`; $('chat-messages').replaceChildren(make('div', 'loading-text', 'Loading messages...'));
  $('online-count').textContent = 'Connecting...'; $('typing-label').textContent = '';
  if (state.socket?.connected) state.socket.emit('room:join', room, ack => { if (!ack?.ok) toast(ack?.message || 'Unable to join channel.', true); });
  try {
    const result = await api(`/api/chat/history?room=${encodeURIComponent(room)}`);
    if (state.room !== room) return;
    $('chat-messages').replaceChildren();
    if (result.messages.length === 0) $('chat-messages').append(make('div', 'loading-text', 'No messages yet. Say hello! 👋'));
    result.messages.forEach(appendMessage);
  } catch (err) { toast(err.message, true); }
}
function appendMessage(message) {
  const feed = $('chat-messages');
  const placeholder = feed.querySelector('.loading-text'); if (placeholder) placeholder.remove();
  if (feed.querySelector(`[data-id="${message.id}"]`)) return;
  const own = message.authorId === state.user?.id;
  const item = make('div', `chat-message${own ? ' own' : ''}`); item.dataset.id = message.id;
  const avatar = make('div', 'chat-avatar', (message.authorName || '?')[0].toUpperCase());
  const body = make('div', 'chat-body'); const meta = make('div', 'chat-meta');
  const time = make('time', '', timeShort(message.createdAt)); time.dateTime = message.createdAt;
  meta.append(make('strong', '', own ? 'You' : message.authorName), time);
  body.append(meta, make('div', 'chat-bubble', message.text)); item.append(avatar, body); feed.append(item);
  feed.scrollTop = feed.scrollHeight;
}
function sendMessage(event) {
  event.preventDefault(); const input = $('chat-input'); const text = input.value.trim();
  if (!text) return;
  if (!state.socket?.connected) return toast('Chat is disconnected. Reconnect to send.', true);
  const room = state.room;
  state.socket.emit('chat:send', { room, text }, ack => {
    if (!ack?.ok) toast(ack?.message || 'Unable to send message.', true);
    else if (state.room === room) input.value = '';
  });
}
async function loadAdmin() {
  if (state.user?.role !== 'admin') return;
  try {
    const [counts, members] = await Promise.all([api('/api/admin/stats'), api('/api/admin/users')]);
    $('admin-users-count').textContent = counts.stats.users;
    $('admin-notes-count').textContent = counts.stats.notes;
    $('admin-messages-count').textContent = counts.stats.messages;
    const target = $('admin-users-table'); target.replaceChildren();
    members.users.forEach(user => {
      const row = make('tr');
      row.append(make('td', 'member-name', user.username), make('td', '', user.email));
      const roleTd = make('td'); roleTd.append(make('span', `role-chip ${user.role === 'admin' ? 'admin' : ''}`, user.role));
      row.append(roleTd, make('td', '', dateShort(user.createdAt))); target.append(row);
    });
  } catch (err) { toast(err.message, true); }
}

$('tab-login').addEventListener('click', () => setAuthMode('login'));
$('tab-signup').addEventListener('click', () => setAuthMode('signup'));
$('toggle-password').addEventListener('click', () => { const input = $('auth-password'); input.type = input.type === 'password' ? 'text' : 'password'; });
$('auth-form').addEventListener('submit', async e => {
  e.preventDefault(); const signup = $('auth-form').dataset.mode === 'signup'; const btn = $('auth-submit'); btn.disabled = true;
  $('auth-error').classList.add('hidden');
  try {
    const body = { email: $('auth-email').value.trim(), password: $('auth-password').value };
    if (signup) body.username = $('auth-username').value.trim();
    const result = await api(`/api/auth/${signup ? 'signup' : 'login'}`, { method: 'POST', body: JSON.stringify(body) });
    await showWorkspace(result.user, result.token); toast(signup ? 'Welcome to SecureConnect!' : 'Welcome back!');
  } catch (err) { $('auth-error').textContent = err.message; $('auth-error').classList.remove('hidden'); }
  finally { btn.disabled = false; }
});
document.querySelectorAll('[data-page]').forEach(el => el.addEventListener('click', () => navigate(el.dataset.page)));
document.querySelectorAll('[data-go]').forEach(el => el.addEventListener('click', () => navigate(el.dataset.go)));
$('logout-btn').addEventListener('click', () => logout());
for (const id of ['banner-create-note', 'quick-new-note', 'new-note-btn']) $(id).addEventListener('click', () => openNote());
$('notes-search').addEventListener('input', renderNotes);
$('note-form').addEventListener('submit', saveNote);
$('cancel-note-btn').addEventListener('click', () => $('note-dialog').close());
$('delete-note-btn').addEventListener('click', deleteNote);
document.querySelectorAll('[data-room]').forEach(el => el.addEventListener('click', () => loadRoom(el.dataset.room)));
$('chat-form').addEventListener('submit', sendMessage);
$('chat-input').addEventListener('input', () => { if (state.socket?.connected) state.socket.emit('chat:typing', state.room); });
setAuthMode('login');
(async () => {
  if (!state.token) return;
  try { const result = await api('/api/auth/me'); await showWorkspace(result.user); }
  catch { logout(false); }
})();

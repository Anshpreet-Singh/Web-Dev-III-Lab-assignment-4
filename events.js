const { EventEmitter } = require('node:events');
const bus = new EventEmitter();
const eventLog = (event, describe) => bus.on(event, (payload) => {
  const timestamp = new Date().toISOString();
  console.log(`[EVENT ${timestamp}] ${event}: ${describe(payload)}`);
});
eventLog('user:registered', p => `${p.username} signed up`);
eventLog('auth:login', p => `${p.username} logged in`);
eventLog('note:created', p => `${p.username} created note ${p.noteId}`);
eventLog('note:updated', p => `${p.username} updated note ${p.noteId}`);
eventLog('note:deleted', p => `${p.username} deleted note ${p.noteId}`);
eventLog('chat:message', p => `[${p.room}] ${p.username}: ${p.text.slice(0, 80)}`);
module.exports = bus;

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { MongoClient } = require('mongodb');
const config = require('./config');
const uid = () => crypto.randomUUID();
const sortDesc = (a, b) => b.createdAt.localeCompare(a.createdAt);

class FileStore {
  constructor(filename) {
    this.filename = filename;
    this.state = { users: [], notes: [], messages: [] };
    this.pending = Promise.resolve();
  }
  async init() {
    await fs.mkdir(path.dirname(this.filename), { recursive: true });
    try {
      const data = JSON.parse(await fs.readFile(this.filename, 'utf8'));
      if (!Array.isArray(data.users) || !Array.isArray(data.notes) || !Array.isArray(data.messages)) {
        throw new Error('Invalid persisted database format');
      }
      this.state = data;
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      await this.save();
    }
  }
  async save() {
    const temp = `${this.filename}.${process.pid}.tmp`;
    await fs.writeFile(temp, JSON.stringify(this.state, null, 2), { mode: 0o600 });
    await fs.rename(temp, this.filename);
  }
  mutate(change) {
    const result = this.pending.then(async () => {
      const value = change();
      await this.save();
      return value;
    });
    this.pending = result.then(() => undefined, () => undefined);
    return result;
  }
  async findUserByEmail(email) { return this.state.users.find(u => u.email === email) || null; }
  async findUserById(id) { return this.state.users.find(u => u.id === id) || null; }
  async createUser({ username, email, passwordHash }) {
    return this.mutate(() => {
      if (this.state.users.some(u => u.email === email)) {
        const err = new Error('Email is already registered'); err.status = 409; throw err;
      }
      const user = { id: uid(), username, email, passwordHash, role: 'user', createdAt: new Date().toISOString() };
      this.state.users.push(user); return user;
    });
  }
  async promoteUser(email) {
    return this.mutate(() => {
      const user = this.state.users.find(u => u.email === email);
      if (!user) return null;
      user.role = 'admin'; return user;
    });
  }
  async listUsers() { return this.state.users.map(({ passwordHash, ...u }) => u).sort(sortDesc); }
  async listNotes(ownerId) { return this.state.notes.filter(n => n.ownerId === ownerId).sort(sortDesc); }
  async getNote(id) { return this.state.notes.find(n => n.id === id) || null; }
  async createNote(ownerId, title, content) {
    return this.mutate(() => {
      const now = new Date().toISOString();
      const note = { id: uid(), ownerId, title, content, createdAt: now, updatedAt: now };
      this.state.notes.push(note); return note;
    });
  }
  async updateNote(id, ownerId, title, content) {
    return this.mutate(() => {
      const note = this.state.notes.find(n => n.id === id && n.ownerId === ownerId);
      if (!note) return null;
      note.title = title; note.content = content; note.updatedAt = new Date().toISOString(); return note;
    });
  }
  async deleteNote(id, ownerId) {
    return this.mutate(() => {
      const i = this.state.notes.findIndex(n => n.id === id && n.ownerId === ownerId);
      if (i < 0) return false;
      this.state.notes.splice(i, 1); return true;
    });
  }
  async addMessage(room, sender, text) {
    return this.mutate(() => {
      const msg = { id: uid(), room, authorId: sender.id, authorName: sender.username, text, createdAt: new Date().toISOString() };
      this.state.messages.push(msg);
      if (this.state.messages.length > 2000) this.state.messages.splice(0, this.state.messages.length - 2000);
      return msg;
    });
  }
  async listMessages(room, limit = 50) { return this.state.messages.filter(m => m.room === room).slice(-limit); }
  async stats() {
    return { users: this.state.users.length, notes: this.state.notes.length, messages: this.state.messages.length };
  }
  async close() { await this.pending; }
}

class MongoStore {
  constructor(uri, dbName) { this.client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 }); this.dbName = dbName; }
  async init() {
    await this.client.connect();
    const db = this.client.db(this.dbName);
    this.users = db.collection('users'); this.notes = db.collection('notes'); this.messages = db.collection('messages');
    await Promise.all([
      this.users.createIndex({ email: 1 }, { unique: true }),
      this.notes.createIndex({ ownerId: 1, createdAt: -1 }),
      this.messages.createIndex({ room: 1, createdAt: -1 })
    ]);
  }
  async findUserByEmail(email) { return this.users.findOne({ email }); }
  async findUserById(id) { return this.users.findOne({ id }); }
  async createUser({ username, email, passwordHash }) {
    const user = { id: uid(), username, email, passwordHash, role: 'user', createdAt: new Date().toISOString() };
    try { await this.users.insertOne(user); return user; }
    catch (err) { if (err.code === 11000) { const e = new Error('Email is already registered'); e.status = 409; throw e; } throw err; }
  }
  async promoteUser(email) {
    return this.users.findOneAndUpdate({ email }, { $set: { role: 'admin' } }, { returnDocument: 'after' });
  }
  async listUsers() { return this.users.find({}, { projection: { _id: 0, passwordHash: 0 } }).sort({ createdAt: -1 }).toArray(); }
  async listNotes(ownerId) { return this.notes.find({ ownerId }, { projection: { _id: 0 } }).sort({ createdAt: -1 }).toArray(); }
  async getNote(id) { return this.notes.findOne({ id }, { projection: { _id: 0 } }); }
  async createNote(ownerId, title, content) {
    const now = new Date().toISOString();
    const note = { id: uid(), ownerId, title, content, createdAt: now, updatedAt: now };
    await this.notes.insertOne(note); delete note._id; return note;
  }
  async updateNote(id, ownerId, title, content) {
    return this.notes.findOneAndUpdate({ id, ownerId }, { $set: { title, content, updatedAt: new Date().toISOString() } }, { returnDocument: 'after', projection: { _id: 0 } });
  }
  async deleteNote(id, ownerId) { return (await this.notes.deleteOne({ id, ownerId })).deletedCount > 0; }
  async addMessage(room, sender, text) {
    const msg = { id: uid(), room, authorId: sender.id, authorName: sender.username, text, createdAt: new Date().toISOString() };
    await this.messages.insertOne(msg); delete msg._id; return msg;
  }
  async listMessages(room, limit = 50) {
    const newest = await this.messages.find({ room }, { projection: { _id: 0 } }).sort({ createdAt: -1 }).limit(limit).toArray();
    return newest.reverse();
  }
  async stats() {
    const [users, notes, messages] = await Promise.all([this.users.countDocuments(), this.notes.countDocuments(), this.messages.countDocuments()]);
    return { users, notes, messages };
  }
  async close() { await this.client.close(); }
}
function createStore() {
  if (config.databaseMode === 'file') return new FileStore(config.dataFile);
  if (config.databaseMode === 'mongodb') return new MongoStore(config.mongoUri, config.mongoDb);
  throw new Error('DATABASE_MODE must be file or mongodb');
}
module.exports = { createStore };

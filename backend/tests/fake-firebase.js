'use strict';

// A deliberately small, in-memory Firestore/Auth double for the APIs used by
// index.ts. Transactions stage writes until the callback succeeds; they do not
// emulate Firestore contention, retries, security rules, or token verification.
class Timestamp {
  constructor(ms) { this.ms = ms; }
  toMillis() { return this.ms; }
  static now() { return new Timestamp(Timestamp.clock); }
  static fromMillis(ms) { return new Timestamp(ms); }
}
Timestamp.clock = Date.now();

const FieldValue = {
  serverTimestamp: () => ({ __operation: 'timestamp' }),
  increment: amount => ({ __operation: 'increment', amount }),
};

function copy(value) {
  if (value instanceof Timestamp) return new Timestamp(value.ms);
  if (Array.isArray(value)) return value.map(copy);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copy(v)]));
  return value;
}

class Snapshot {
  constructor(id, value) { this.id = id; this.value = copy(value); this.exists = value !== undefined; }
  data() { return copy(this.value); }
}

class Document {
  constructor(db, path) { this.db = db; this.path = path; this.id = path.split('/').pop(); }
  collection(name) { return new Collection(this.db, `${this.path}/${name}`); }
  async get() { return new Snapshot(this.id, this.db.docs.get(this.path)); }
}

class Collection {
  constructor(db, path, filter = null) { this.db = db; this.path = path; this.filter = filter; }
  doc(id = `generated-${++this.db.nextId}`) { return new Document(this.db, `${this.path}/${id}`); }
  where(field, op, value) {
    if (op !== '==') throw new Error(`Unsupported query ${op}`);
    return new Collection(this.db, this.path, [field, value]);
  }
  async get() {
    const prefix = `${this.path}/`;
    const docs = [...this.db.docs.entries()]
      .filter(([path, data]) => path.startsWith(prefix) && !path.slice(prefix.length).includes('/') && (!this.filter || data[this.filter[0]] === this.filter[1]))
      .map(([path, data]) => new Snapshot(path.slice(prefix.length), data));
    return { docs };
  }
  async add(data) { const ref = this.doc(); this.db.write('create', ref, data); return ref; }
}

class FakeFirestore {
  constructor() { this.docs = new Map(); this.nextId = 0; }
  collection(name) { return new Collection(this, name); }
  write(kind, ref, data) {
    if (kind === 'delete') { this.docs.delete(ref.path); return; }
    const previous = this.docs.get(ref.path);
    if (kind === 'create' && previous !== undefined) throw new Error('Document already exists');
    if (kind === 'update' && previous === undefined) throw new Error('Document does not exist');
    const resolved = Object.fromEntries(Object.entries(data).map(([key, value]) => {
      if (value && value.__operation === 'timestamp') return [key, Timestamp.now()];
      if (value && value.__operation === 'increment') return [key, (previous?.[key] || 0) + value.amount];
      return [key, copy(value)];
    }));
    this.docs.set(ref.path, kind === 'update' ? { ...previous, ...resolved } : resolved);
  }
  async runTransaction(callback) {
    const writes = [];
    const tx = {
      get: ref => ref.get(),
      create: (ref, data) => writes.push(['create', ref, data]),
      update: (ref, data) => writes.push(['update', ref, data]),
      delete: ref => writes.push(['delete', ref]),
    };
    const result = await callback(tx);
    for (const [kind, ref, data] of writes) this.write(kind, ref, data);
    return result;
  }
  seed(path, data) { this.docs.set(path, copy(data)); }
}

function makeFirebase() {
  const db = new FakeFirestore();
  const tokens = new Map();
  const auth = {
    async createCustomToken(uid, claims) {
      // Stand in for Firebase's custom-token-to-ID-token exchange.
      const token = `student-token-${uid}`;
      tokens.set(token, { uid, ...claims });
      return token;
    },
    async verifyIdToken(token, checkRevoked) {
      if (checkRevoked !== true || !tokens.has(token)) throw new Error('Invalid token');
      return tokens.get(token);
    },
  };
  return {
    db, tokens, Timestamp,
    admin: { apps: [{}], app: () => ({}), auth: () => auth },
    firestore: { getFirestore: () => db, FieldValue, Timestamp },
  };
}
module.exports = { makeFirebase };

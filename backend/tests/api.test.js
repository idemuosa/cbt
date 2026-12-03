'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { makeFirebase } = require('./fake-firebase');

// Intercept only Firebase imports while loading the real Express application.
// No credentials, emulator, networked Firebase service, or new dependency is needed.
require('ts-node/register');
const firebase = makeFirebase();
const originalLoad = Module._load;
let app;
try {
  Module._load = function (request, parent, isMain) {
    if (request === 'firebase-admin') return firebase.admin;
    if (request === 'firebase-admin/firestore') return firebase.firestore;
    return originalLoad.call(this, request, parent, isMain);
  };
  ({ app } = require('../src/index'));
} finally {
  Module._load = originalLoad;
}

test('CBT API workflow and access controls', async t => {
  firebase.db.seed('users/admin-1', { role: 'admin', fullName: 'Admin' });
  firebase.db.seed('users/not-admin', { role: 'student' });
  firebase.tokens.set('admin-token', { uid: 'admin-1' });
  firebase.tokens.set('forged-admin', { uid: 'not-admin', role: 'admin' });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  t.after(() => new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve())));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function request(method, path, token, body) {
    const response = await fetch(base + path, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() };
  }
  async function expect(method, path, token, body, status) {
    const response = await request(method, path, token, body);
    assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(response.body)}`);
    return response.body;
  }
  const admin = 'admin-token';
  await expect('GET', '/api/me', null, undefined, 401);
  await expect('GET', '/api/me', 'invalid-token', undefined, 401);
  await expect('GET', '/api/admin/students', 'forged-admin', undefined, 403);
  assert.deepEqual(await expect('GET', '/api/me', admin, undefined, 200), { role: 'admin', fullName: 'Admin' });
  await expect('GET', '/api/exams', admin, undefined, 403);

  const alice = await expect('POST', '/api/admin/students', admin, { fullName: ' Alice ', matricNumber: '  cbt-1 ' }, 201);
  assert.equal(alice.matricNumber, 'CBT-1');
  assert.equal(alice.fullName, 'Alice');
  await expect('POST', '/api/admin/students', admin, { fullName: 'Duplicate', matricNumber: 'cbt-1' }, 409);
  // Legacy registrations may have examNumber instead of matricNumber.
  firebase.db.seed('candidates/legacy', { fullName: 'Legacy', examNumber: 'OLD-1', status: 'active' });
  await expect('POST', '/api/admin/students', admin, { fullName: 'Duplicate legacy', matricNumber: 'old-1' }, 409);
  const bob = await expect('POST', '/api/admin/students', admin, { fullName: 'Bob', matricNumber: 'CBT-2' }, 201);
  const aliceToken = (await expect('POST', '/api/auth/student', null, { matricNumber: ' cbt-1 ' }, 200)).customToken;
  const bobToken = (await expect('POST', '/api/auth/student', null, { matricNumber: 'CBT-2' }, 200)).customToken;
  assert.deepEqual(await expect('GET', '/api/me', aliceToken, undefined, 200), { role: 'student', fullName: 'Alice', matricNumber: 'CBT-1' });
  await expect('GET', '/api/admin/students', aliceToken, undefined, 403);
  await expect('POST', '/api/auth/student', null, { matricNumber: 'missing' }, 403);
  await expect('PATCH', `/api/admin/students/${alice.id}`, admin, { status: 'suspended' }, 200);
  await expect('POST', '/api/auth/student', null, { matricNumber: 'CBT-1' }, 403);
  await expect('GET', '/api/me', aliceToken, undefined, 403);
  await expect('PATCH', `/api/admin/students/${alice.id}`, admin, { status: 'active' }, 200);

  const exam = await expect('POST', '/api/admin/exams', admin, { title: 'Biology', subject: 'Science', durationMinutes: 1 }, 201);
  const mcq = await expect('POST', `/api/admin/exams/${exam.id}/questions`, admin, { text: 'Pick one', type: 'mcq', options: ['A', 'B'], correctOptionIndex: 1, rubric: 'secret key' }, 201);
  const essay = await expect('POST', `/api/admin/exams/${exam.id}/questions`, admin, { text: 'Explain', type: 'essay', rubric: 'secret rubric' }, 201);
  const adminQuestions = await expect('GET', `/api/admin/exams/${exam.id}/questions`, admin, undefined, 200);
  assert.equal(adminQuestions.find(q => q.id === mcq.id).correctOptionIndex, 1);
  const examList = await expect('GET', '/api/exams', aliceToken, undefined, 200);
  assert.equal(examList.find(e => e.id === exam.id).totalQuestions, 2);
  const attempt = await expect('POST', `/api/exams/${exam.id}/start`, aliceToken, {}, 200);
  assert.equal(attempt.questions.length, 2);
  assert.ok(attempt.questions.some(q => q.id === mcq.id));
  for (const q of attempt.questions) {
    assert.equal(Object.hasOwn(q, 'correctOptionIndex'), false);
    assert.equal(Object.hasOwn(q, 'rubric'), false);
  }
  assert.ok(!JSON.stringify(attempt).includes('secret'));
  await expect('PUT', `/api/attempts/${attempt.attemptId}/answers`, aliceToken, { answers: { [mcq.id]: 99 } }, 400);
  await expect('PUT', `/api/attempts/${attempt.attemptId}/answers`, aliceToken, { answers: { unknown: 0 } }, 400);
  await expect('PUT', `/api/attempts/${attempt.attemptId}/answers`, aliceToken, { answers: { [mcq.id]: 0, [essay.id]: 'first' } }, 200);
  await expect('PUT', `/api/attempts/${attempt.attemptId}/answers`, aliceToken, { answers: { [mcq.id]: 1 } }, 200);
  const resumed = await expect('POST', `/api/exams/${exam.id}/start`, aliceToken, {}, 200);
  assert.equal(resumed.attemptId, attempt.attemptId);
  assert.deepEqual(resumed.answers, { [mcq.id]: 1 }); // drafts replace, not merge

  await expect('PUT', `/api/attempts/${attempt.attemptId}/answers`, bobToken, { answers: { [mcq.id]: 0 } }, 404);
  await expect('POST', `/api/attempts/${attempt.attemptId}/submit`, bobToken, { answers: {} }, 404);
  assert.deepEqual(await expect('GET', '/api/results', bobToken, undefined, 200), []);
  await expect('POST', `/api/attempts/${attempt.attemptId}/submit`, aliceToken, { answers: { [mcq.id]: 1, [essay.id]: 'A complete answer' } }, 200);
  await expect('PUT', `/api/attempts/${attempt.attemptId}/answers`, aliceToken, { answers: {} }, 409);
  await expect('POST', `/api/exams/${exam.id}/start`, aliceToken, {}, 409);
  const pending = await expect('GET', '/api/results', aliceToken, undefined, 200);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].status, 'pending');
  assert.equal(Object.hasOwn(pending[0], 'score'), false);
  assert.equal(Object.hasOwn(pending[0], 'totalPossible'), false);
  const adminAttempts = await expect('GET', '/api/admin/attempts', admin, undefined, 200);
  assert.equal(adminAttempts.find(a => a.id === attempt.attemptId).score, 1);
  await expect('POST', `/api/admin/attempts/${attempt.attemptId}/release`, admin, {}, 409);
  await expect('PATCH', `/api/admin/attempts/${attempt.attemptId}/mark`, admin, { marks: { [mcq.id]: 1 } }, 400);
  await expect('PATCH', `/api/admin/attempts/${attempt.attemptId}/mark`, admin, { marks: { [essay.id]: 1.1 } }, 400);
  const marked = await expect('PATCH', `/api/admin/attempts/${attempt.attemptId}/mark`, admin, { marks: { [essay.id]: 0.5 } }, 200);
  assert.equal(marked.score, 1.5);
  const stillPending = await expect('GET', '/api/results', aliceToken, undefined, 200);
  assert.equal(Object.hasOwn(stillPending[0], 'score'), false);
  await expect('POST', `/api/admin/attempts/${attempt.attemptId}/release`, admin, {}, 200);
  const released = await expect('GET', '/api/results', aliceToken, undefined, 200);
  assert.equal(released[0].status, 'released');
  assert.equal(released[0].score, 1.5);
  assert.equal(released[0].totalPossible, 2);
  await expect('PATCH', `/api/admin/attempts/${attempt.attemptId}/mark`, admin, { marks: { [essay.id]: 1 } }, 409);
  assert.deepEqual(await expect('GET', '/api/results', bobToken, undefined, 200), []);

  // Advance the fake clock rather than sleeping: late submit must use the last draft.
  const timed = await expect('POST', '/api/admin/exams', admin, { title: 'Timed', subject: 'Science', durationMinutes: 1 }, 201);
  const timedQuestion = await expect('POST', `/api/admin/exams/${timed.id}/questions`, admin, { text: 'Timed question', type: 'mcq', options: ['A', 'B'], correctOptionIndex: 1 }, 201);
  const timedAttempt = await expect('POST', `/api/exams/${timed.id}/start`, bobToken, {}, 200);
  await expect('PUT', `/api/attempts/${timedAttempt.attemptId}/answers`, bobToken, { answers: { [timedQuestion.id]: 0 } }, 200);
  firebase.Timestamp.clock = Date.parse(timedAttempt.deadline);
  await expect('PUT', `/api/attempts/${timedAttempt.attemptId}/answers`, bobToken, { answers: { [timedQuestion.id]: 1 } }, 409);
  await expect('POST', `/api/attempts/${timedAttempt.attemptId}/submit`, bobToken, { answers: { [timedQuestion.id]: 1 } }, 200);
  const afterExpiry = await expect('GET', '/api/admin/attempts', admin, undefined, 200);
  const expired = afterExpiry.find(a => a.id === timedAttempt.attemptId);
  assert.equal(expired.score, 0);
  assert.deepEqual(expired.answers, { [timedQuestion.id]: 0 });
  assert.equal((await expect('GET', '/api/results', aliceToken, undefined, 200)).length, 1);
  assert.equal((await expect('GET', '/api/results', bobToken, undefined, 200)).length, 1);
  assert.notEqual(alice.id, bob.id);
});

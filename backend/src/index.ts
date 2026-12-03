import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import * as dotenv from 'dotenv';
import * as admin from 'firebase-admin';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { createHash } from 'crypto';

dotenv.config();
if (!admin.apps.length) {
  admin.initializeApp({
    credential: process.env.FIREBASE_SERVICE_ACCOUNT
      ? admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT))
      : admin.credential.applicationDefault(),
    projectId: process.env.GOOGLE_CLOUD_PROJECT || 'gen-lang-client-0647722401',
  });
}
// The Docker build contains only backend files; this default matches firebase-applet-config.json.
const db = getFirestore(admin.app(), process.env.FIRESTORE_DATABASE_ID || 'ai-studio-9a831c3f-8e3b-4607-9d3e-f16cb91978f7');
export const app = express();
app.use(helmet());
app.use(cors());
app.use(morgan('dev'));
app.use(express.json({ limit: '256kb' }));

class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
const fail = (status: number, message: string): never => { throw new HttpError(status, message); };
const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => { Promise.resolve(fn(req, res)).catch(next); };
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const studentUid = (id: string) => `student_${hash(id)}`;
const normalize = (v: unknown) => typeof v === 'string' ? v.trim().toUpperCase() : '';
const candidateNumbers = (d: FirebaseFirestore.DocumentData) => [normalize(d.matricNumber), normalize(d.examNumber)].filter(Boolean);
const string = (v: unknown, max = 200) => typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max;
const docId = (value: unknown): string => {
  if (typeof value !== 'string' || !value || value.includes('/') || value === '.' || value === '..' || value.length > 1500) return fail(400, 'Invalid ID');
  return value;
};
const candidateView = (id: string, d: FirebaseFirestore.DocumentData) => ({ id, fullName: d.fullName || '', matricNumber: normalize(d.matricNumber || d.examNumber), status: d.status });
const examView = (id: string, d: FirebaseFirestore.DocumentData) => ({ id, title: d.title || '', subject: d.subject || '', description: d.description || '', durationMinutes: d.durationMinutes, totalQuestions: d.totalQuestions || 0 });
type Question = { id: string; text: string; type: 'mcq' | 'essay'; options: string[]; correctOptionIndex: number | null; rubric: string };
const questionView = (id: string, d: FirebaseFirestore.DocumentData): Question => ({ id, text: d.text, type: d.type === 'essay' ? 'essay' : 'mcq', options: Array.isArray(d.options) ? d.options : [], correctOptionIndex: Number.isInteger(d.correctOptionIndex) ? d.correctOptionIndex : null, rubric: typeof d.rubric === 'string' ? d.rubric : '' });
const publicQuestions = (qs: Question[]) => qs.map(({ id, text, type, options }) => ({ id, text, type, options }));
type Principal = { role: 'admin' | 'student'; uid: string; candidateId?: string; fullName: string; matricNumber?: string };
type AuthedRequest = Request & { principal?: Principal };
const principal = (req: Request) => (req as AuthedRequest).principal!;

app.post('/api/auth/student', wrap(async (req, res) => {
  const number = normalize(req.body?.matricNumber);
  if (!number || number.length > 200) return fail(400, 'Invalid matric number');
  const all = await db.collection('candidates').get();
  const matches = all.docs.filter(d => candidateNumbers(d.data()).includes(number));
  if (matches.length !== 1 || matches[0].data().status !== 'active') return fail(403, 'Candidate not found or inactive');
  const id = matches[0].id;
  const customToken = await admin.auth().createCustomToken(studentUid(id), { role: 'student', candidateId: id });
  return res.json({ customToken });
}));

app.use('/api', (req, res, next) => {
  const header = req.headers.authorization;
  if (!header || !/^Bearer \S+$/.test(header)) return res.status(401).json({ error: 'Authentication required' });
  void (async () => {
    let token: admin.auth.DecodedIdToken;
    try { token = await admin.auth().verifyIdToken(header.slice(7), true); }
    catch { throw new HttpError(401, 'Invalid token'); }
    const user = await db.collection('users').doc(token.uid).get();
    if (user.exists && user.data()?.role === 'admin') {
      const data = user.data()!;
      (req as AuthedRequest).principal = { role: 'admin', uid: token.uid, fullName: data.fullName || data.displayName || '' };
    } else if (token.role === 'student' && typeof token.candidateId === 'string' && token.uid === studentUid(token.candidateId)) {
      const candidate = await db.collection('candidates').doc(docId(token.candidateId)).get();
      if (!candidate.exists || candidate.data()?.status !== 'active') throw new HttpError(403, 'Candidate inactive');
      const data = candidate.data()!;
      (req as AuthedRequest).principal = { role: 'student', uid: token.uid, candidateId: candidate.id, fullName: data.fullName || '', matricNumber: normalize(data.matricNumber || data.examNumber) };
    } else throw new HttpError(403, 'Access denied');
    next();
  })().catch(next);
});
const requireRole = (role: 'admin' | 'student') => (req: Request, _res: Response, next: NextFunction) => principal(req).role === role ? next() : next(new HttpError(403, 'Access denied'));
app.get('/api/me', wrap(async (req, res) => { const p = principal(req); return res.json({ role: p.role, fullName: p.fullName, ...(p.matricNumber ? { matricNumber: p.matricNumber } : {}) }); }));
app.use('/api/admin', requireRole('admin'));

app.get('/api/admin/students', wrap(async (_req, res) => {
  const docs = await db.collection('candidates').get();
  return res.json(docs.docs.map(d => candidateView(d.id, d.data())));
}));
app.post('/api/admin/students', wrap(async (req, res) => {
  const { fullName } = req.body || {}; const number = normalize(req.body?.matricNumber);
  if (!string(fullName) || !number || number.length > 200) return fail(400, 'Invalid student');
  const ref = db.collection('candidates').doc();
  const lock = db.collection('candidate_numbers').doc(hash(number));
  await db.runTransaction(async tx => {
    const [existing, all] = await Promise.all([tx.get(lock), tx.get(db.collection('candidates'))]);
    if (existing.exists || all.docs.some(d => candidateNumbers(d.data()).includes(number))) return fail(409, 'Matric number already registered');
    tx.create(lock, { candidateId: ref.id });
    tx.create(ref, { fullName: fullName.trim(), matricNumber: number, status: 'active', createdAt: FieldValue.serverTimestamp() });
  });
  return res.status(201).json(candidateView(ref.id, { fullName: fullName.trim(), matricNumber: number, status: 'active' }));
}));
app.patch('/api/admin/students/:id', wrap(async (req, res) => {
  const status = req.body?.status; if (status !== 'active' && status !== 'suspended') return fail(400, 'Invalid status');
  const ref = db.collection('candidates').doc(docId(req.params.id));
  const data = await db.runTransaction(async tx => { const snap = await tx.get(ref); if (!snap.exists) return fail(404, 'Student not found'); tx.update(ref, { status }); return { ...snap.data(), status }; });
  return res.json(candidateView(ref.id, data));
}));
app.get('/api/admin/exams', wrap(async (_req, res) => { const docs = await db.collection('exams').get(); return res.json(docs.docs.map(d => examView(d.id, d.data()))); }));
app.post('/api/admin/exams', wrap(async (req, res) => {
  const { title, subject, description = '', durationMinutes } = req.body || {};
  if (!string(title) || !string(subject) || typeof description !== 'string' || description.length > 5000 || !Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 300) return fail(400, 'Invalid exam');
  const data = { title: title.trim(), subject: subject.trim(), description: description.trim(), durationMinutes, totalQuestions: 0 };
  const ref = await db.collection('exams').add({ ...data, createdAt: FieldValue.serverTimestamp() });
  return res.status(201).json(examView(ref.id, data));
}));
app.get('/api/admin/exams/:id/questions', wrap(async (req, res) => {
  const exam = db.collection('exams').doc(docId(req.params.id)); if (!(await exam.get()).exists) return fail(404, 'Exam not found');
  const docs = await exam.collection('questions').get(); return res.json(docs.docs.map(d => questionView(d.id, d.data())));
}));
app.post('/api/admin/exams/:id/questions', wrap(async (req, res) => {
  const { text, type, options = [], correctOptionIndex = null, rubric = '' } = req.body || {};
  if (!string(text, 5000) || !['mcq', 'essay'].includes(type) || !Array.isArray(options) || options.length > 6 || options.some((o: unknown) => !string(o, 1000)) || typeof rubric !== 'string' || rubric.length > 5000 || (type === 'mcq' && (options.length < 2 || !Number.isInteger(correctOptionIndex) || correctOptionIndex < 0 || correctOptionIndex >= options.length))) return fail(400, 'Invalid question');
  const exam = db.collection('exams').doc(docId(req.params.id)); const ref = exam.collection('questions').doc();
  const data = { text: text.trim(), type, options: type === 'mcq' ? options : [], correctOptionIndex: type === 'mcq' ? correctOptionIndex : null, rubric: rubric.trim() };
  await db.runTransaction(async tx => { const snap = await tx.get(exam); if (!snap.exists) return fail(404, 'Exam not found'); if ((snap.data()?.totalQuestions || 0) >= 100) return fail(400, 'Question limit reached'); tx.create(ref, data); tx.update(exam, { totalQuestions: FieldValue.increment(1) }); });
  return res.status(201).json(questionView(ref.id, data));
}));
app.delete('/api/admin/exams/:id/questions/:questionId', wrap(async (req, res) => {
  const exam = db.collection('exams').doc(docId(req.params.id)); const ref = exam.collection('questions').doc(docId(req.params.questionId));
  await db.runTransaction(async tx => { const [e, q] = await Promise.all([tx.get(exam), tx.get(ref)]); if (!e.exists || !q.exists) return fail(404, 'Question not found'); tx.delete(ref); tx.update(exam, { totalQuestions: Math.max(0, (e.data()?.totalQuestions || 0) - 1) }); });
  return res.json({ success: true });
}));

// Use a new, previously default-denied collection: legacy client-written attempts are untrusted.
const validAttempt = (d: FirebaseFirestore.DocumentData | undefined) => d?.schemaVersion === 1 && Array.isArray(d.questions) && typeof d.candidateId === 'string' && typeof d.examId === 'string';
const attemptView = (id: string, d: FirebaseFirestore.DocumentData) => ({ id, studentName: d.studentName, matricNumber: d.matricNumber, examTitle: d.examTitle, score: d.score ?? null, totalPossible: d.totalPossible, status: d.status, released: d.released === true, answers: d.answers || {}, marks: d.marks || {}, questions: d.questions });

// Drafts are complete replacements, not patches. Validate against the immutable attempt snapshot.
const validateAnswers = (answers: unknown, questions: Question[]): Record<string, number | string> => {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return fail(400, 'Invalid answers');
  const byId = new Map(questions.map(q => [q.id, q]));
  const clean: Record<string, number | string> = Object.create(null);
  for (const [id, value] of Object.entries(answers)) {
    const q = byId.get(id);
    if (!q || (q.type === 'mcq' ? !Number.isInteger(value) || (value as number) < 0 || (value as number) >= q.options.length : typeof value !== 'string' || value.length > 10000)) return fail(400, 'Invalid answer');
    clean[id] = value as number | string;
  }
  return clean;
};
const ownedAttempt = (d: FirebaseFirestore.DocumentData | undefined, id: string, candidateId: string | undefined) => {
  if (!validAttempt(d) || d!.candidateId !== candidateId || id !== hash(`${d!.candidateId}:${d!.examId}`)) return fail(404, 'Attempt not found');
  return d!;
};
const attemptDeadline = (d: FirebaseFirestore.DocumentData) => {
  if (!(d.deadline instanceof Timestamp)) return fail(409, 'Invalid attempt deadline');
  return d.deadline.toMillis();
};
app.get('/api/admin/attempts', wrap(async (_req, res) => {
  const docs = await db.collection('cbt_attempts').where('schemaVersion', '==', 1).get();
  return res.json(docs.docs.filter(d => validAttempt(d.data())).map(d => attemptView(d.id, d.data())));
}));
app.patch('/api/admin/attempts/:id/mark', wrap(async (req, res) => {
  const marks = req.body?.marks; if (!marks || typeof marks !== 'object' || Array.isArray(marks)) return fail(400, 'Invalid marks');
  const ref = db.collection('cbt_attempts').doc(docId(req.params.id));
  const result = await db.runTransaction(async tx => {
    const snap = await tx.get(ref); const d = snap.data(); if (!validAttempt(d)) return fail(404, 'Attempt not found');
    if (d!.status !== 'pending' || d!.released) return fail(409, 'Attempt cannot be marked');
    const qs = d!.questions as Question[]; const essayIds = new Set(qs.filter(q => q.type === 'essay').map(q => q.id));
    for (const [id, value] of Object.entries(marks)) if (!essayIds.has(id) || typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) return fail(400, 'Invalid essay mark');
    const merged = { ...(d!.marks || {}), ...marks };
    const score = qs.reduce((sum, q) => sum + (q.type === 'essay' ? (merged[q.id] ?? 0) : (d!.answers?.[q.id] === q.correctOptionIndex ? 1 : 0)), 0);
    tx.update(ref, { marks: merged, score, markedAt: FieldValue.serverTimestamp() }); return { ...d, marks: merged, score };
  });
  return res.json(attemptView(ref.id, result));
}));
app.post('/api/admin/attempts/:id/release', wrap(async (req, res) => {
  const ref = db.collection('cbt_attempts').doc(docId(req.params.id));
  const result = await db.runTransaction(async tx => {
    const snap = await tx.get(ref); const d = snap.data(); if (!validAttempt(d)) return fail(404, 'Attempt not found');
    if (d!.status !== 'pending' && d!.status !== 'released') return fail(409, 'Attempt not submitted');
    if ((d!.questions as Question[]).some(q => q.type === 'essay' && (typeof d!.marks?.[q.id] !== 'number' || d!.marks[q.id] < 0 || d!.marks[q.id] > 1))) return fail(409, 'Essay marking incomplete');
    tx.update(ref, { status: 'released', released: true, releasedAt: FieldValue.serverTimestamp() }); return { ...d, status: 'released', released: true };
  }); return res.json(attemptView(ref.id, result));
}));

app.get('/api/exams', requireRole('student'), wrap(async (_req, res) => { const docs = await db.collection('exams').get(); return res.json(docs.docs.map(d => examView(d.id, d.data()))); }));
app.get('/api/results', requireRole('student'), wrap(async (req, res) => {
  const docs = await db.collection('cbt_attempts').where('candidateId', '==', principal(req).candidateId).get();
  return res.json(docs.docs.filter(d => validAttempt(d.data())).map(doc => { const d = doc.data(); const released = d.status === 'released' && d.released === true; return { id: doc.id, examId: d.examId, examTitle: d.examTitle, status: released ? 'released' : d.status === 'in-progress' ? 'in-progress' : 'pending', ...(released ? { score: d.score, totalPossible: d.totalPossible } : {}) }; }));
}));
app.post('/api/exams/:id/start', requireRole('student'), wrap(async (req, res) => {
  const examId = docId(req.params.id); const p = principal(req); const exam = db.collection('exams').doc(examId);
  const ref = db.collection('cbt_attempts').doc(hash(`${p.candidateId}:${examId}`));
  const result = await db.runTransaction(async tx => {
    const [existing, e, questions, matches] = await Promise.all([tx.get(ref), tx.get(exam), tx.get(exam.collection('questions')), tx.get(db.collection('cbt_attempts').where('candidateId', '==', p.candidateId))]);
    if (matches.docs.some(d => d.id !== ref.id && d.data().examId === examId)) return fail(409, 'Ambiguous existing attempt; contact an administrator');
    if (existing.exists) {
      const d = existing.data(); if (!validAttempt(d) || d!.candidateId !== p.candidateId || d!.examId !== examId) return fail(409, 'Ambiguous existing attempt');
      if (d!.status !== 'in-progress') return fail(409, 'Exam already submitted');
      return d!;
    }
    if (!e.exists) return fail(404, 'Exam not found');
    const ed = e.data()!; const qs = questions.docs.map(d => questionView(d.id, d.data()));
    if (!Number.isInteger(ed.durationMinutes) || ed.durationMinutes < 1 || ed.durationMinutes > 300 || !qs.length || qs.length > 100 || Buffer.byteLength(JSON.stringify(qs), 'utf8') > 500000 || qs.some(q => !string(q.text, 5000) || q.rubric.length > 5000 || q.options.length > 6 || q.options.some(o => !string(o, 1000)) || (q.type === 'mcq' && (q.options.length < 2 || q.correctOptionIndex === null || q.correctOptionIndex < 0 || q.correctOptionIndex >= q.options.length)))) return fail(409, 'Exam is not ready');
    const now = Timestamp.now(); const deadline = Timestamp.fromMillis(now.toMillis() + ed.durationMinutes * 60000);
    const data = { schemaVersion: 1, candidateId: p.candidateId, studentName: p.fullName, matricNumber: p.matricNumber || '', examId, examTitle: ed.title || '', exam: examView(examId, ed), questions: qs, status: 'in-progress', released: false, answers: {}, totalPossible: qs.length, deadline };
    tx.create(ref, { ...data, startedAt: FieldValue.serverTimestamp() }); return data;
  });
  const deadline = attemptDeadline(result);
  return res.json({ attemptId: ref.id, exam: result.exam, questions: publicQuestions(result.questions), answers: result.answers || {}, deadline: new Date(deadline).toISOString() });
}));
app.put('/api/attempts/:id/answers', requireRole('student'), wrap(async (req, res) => {
  const ref = db.collection('cbt_attempts').doc(docId(req.params.id));
  const answers = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const d = ownedAttempt(snap.data(), ref.id, principal(req).candidateId);
    if (d.status !== 'in-progress') return fail(409, 'Attempt already submitted');
    const deadline = attemptDeadline(d);
    if (Timestamp.now().toMillis() >= deadline) return fail(409, 'Attempt deadline passed');
    const clean = validateAnswers(req.body?.answers, d.questions as Question[]);
    // Check again after validation, and on every transaction retry.
    if (Timestamp.now().toMillis() >= deadline) return fail(409, 'Attempt deadline passed');
    tx.update(ref, { answers: clean });
    return clean;
  });
  return res.json({ answers });
}));
app.post('/api/attempts/:id/submit', requireRole('student'), wrap(async (req, res) => {
  const ref = db.collection('cbt_attempts').doc(docId(req.params.id));
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const d = ownedAttempt(snap.data(), ref.id, principal(req).candidateId);
    if (d.status === 'pending' || d.status === 'released') return;
    if (d.status !== 'in-progress') return fail(409, 'Attempt cannot be submitted');
    const deadline = attemptDeadline(d);
    const qs = d.questions as Question[];
    let clean: Record<string, number | string> = d.answers || {};
    if (Timestamp.now().toMillis() < deadline) {
      const submitted = validateAnswers(req.body?.answers, qs);
      // If the deadline elapsed during validation, retain the last saved draft instead.
      if (Timestamp.now().toMillis() < deadline) clean = submitted;
    }
    const score = qs.reduce((sum, q) => sum + (q.type === 'mcq' && clean[q.id] === q.correctOptionIndex ? 1 : 0), 0);
    tx.update(ref, { answers: clean, score, marks: {}, status: 'pending', submittedAt: FieldValue.serverTimestamp() });
  }); return res.json({ status: 'pending' });
}));
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  console.error('API error:', err); return res.status(500).json({ error: 'Internal server error' });
});
if (require.main === module) {
  const port = process.env.PORT || 3001;
  app.listen(port, () => console.log(`CBT API listening on ${port}`));
}

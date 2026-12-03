import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, ArrowRight, BookOpen, CheckCircle2, Clock3, GraduationCap, Send } from 'lucide-react';
import { api } from '@/src/lib/api';

type Answers = Record<string, number | string>;
type Question = { id: string; text: string; type: 'mcq' | 'essay'; options: string[] };
type Session = { attemptId: string; exam: { id: string; title: string; subject: string; durationMinutes: number }; questions: Question[]; deadline: string; answers: Answers };
type LocalDraft = { answers: Answers; baseAnswers: Answers };
type SaveState = 'saved' | 'unsaved' | 'saving' | 'error';

const validAnswers = (value: unknown): value is Answers => !!value && typeof value === 'object' && !Array.isArray(value) && Object.values(value).every(item => typeof item === 'string' || (typeof item === 'number' && Number.isFinite(item)));
const sameAnswers = (a: Answers, b: Answers) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(key => a[key] === b[key]);

const draftKey = (attemptId: string) => `kesia-attempt-${attemptId}-answers`;
const isAnswered = (answer: number | string | undefined) => answer !== undefined && (typeof answer === 'number' || answer.trim().length > 0);
const errorMessage = (error: unknown, fallback: string) => error instanceof Error && error.message ? error.message : fallback;

export default function ExamPlayer() {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();
  const [session, setSession] = useState<Session | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const answersRef = useRef<Answers>({});
  const savedAnswersRef = useRef<Answers>({});
  const saveInFlightRef = useRef(false);
  const saveTimerRef = useRef<number | undefined>(undefined);
  const finishedRef = useRef(false);
  const submittingRef = useRef(false);
  const autoSubmittedRef = useRef(false);
  const [current, setCurrent] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [error, setError] = useState('');
  const [storageError, setStorageError] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [saveError, setSaveError] = useState('');
  const [draftNotice, setDraftNotice] = useState('');
  const [submittedAfterDeadline, setSubmittedAfterDeadline] = useState(false);

  const writeLocalDraft = (attemptId: string, draft: Answers, baseAnswers: Answers) => {
    try { localStorage.setItem(draftKey(attemptId), JSON.stringify({ answers: draft, baseAnswers })); setStorageError(false); }
    catch { setStorageError(true); }
  };

  const start = async () => {
    if (!examId || starting) return;
    setStarting(true);
    setError('');
    try {
      const data = await api<Session>(`/api/exams/${encodeURIComponent(examId)}/start`, { method: 'POST' });
      if (!Number.isFinite(new Date(data.deadline).getTime())) throw new Error('The examination deadline is invalid. Please contact the administrator.');
      if (!validAnswers(data.answers)) throw new Error('The server did not provide a valid saved draft. Please try again or contact the administrator.');
      const serverAnswers = data.answers;
      let draft = serverAnswers;
      try {
        const saved = localStorage.getItem(draftKey(data.attemptId));
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          const local = parsed as Partial<LocalDraft> | null;
          if (local && validAnswers(local.answers) && validAnswers(local.baseAnswers) && sameAnswers(local.baseAnswers, serverAnswers) && Date.now() < new Date(data.deadline).getTime()) {
            draft = local.answers;
          } else {
            setDraftNotice('A local draft could not be safely reconciled with the server. The server-saved answers are shown instead.');
          }
        }
      } catch { setStorageError(true); }
      savedAnswersRef.current = serverAnswers;
      answersRef.current = draft;
      setAnswers(draft);
      setSaveState(sameAnswers(draft, serverAnswers) ? 'saved' : 'unsaved');
      setRemaining(Math.max(0, Math.ceil((new Date(data.deadline).getTime() - Date.now()) / 1000)));
      setSession(data);
    } catch (err) { setError(errorMessage(err, 'Could not start the examination. Please try again.')); }
    finally { setStarting(false); }
  };

  const submit = useCallback(async () => {
    if (!session || submittingRef.current || completed) return;
    submittingRef.current = true;
    window.clearTimeout(saveTimerRef.current);
    setSubmitting(true);
    setError('');
    // Submit the latest snapshot immediately rather than waiting for a draft request:
    // a slow save must not push a timely submission past the deadline.
    const snapshot = answersRef.current;
    try {
      await api<{ status: 'pending' }>(`/api/attempts/${encodeURIComponent(session.attemptId)}/submit`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ answers: snapshot }),
      });
      finishedRef.current = true;
      const possiblyExpired = Date.now() >= new Date(session.deadline).getTime();
      setSubmittedAfterDeadline(possiblyExpired);
      if (!possiblyExpired || sameAnswers(snapshot, savedAnswersRef.current)) {
        try { localStorage.removeItem(draftKey(session.attemptId)); } catch { /* Submission is already recorded. */ }
      }
      setCompleted(true);
    } catch (err) { setError(errorMessage(err, 'Submission failed. Please try again.')); }
    finally { submittingRef.current = false; setSubmitting(false); }
  }, [session, completed]);

  useEffect(() => {
    if (!session || completed || saveState !== 'unsaved' || submitting) return;
    const save = async () => {
      if (saveInFlightRef.current || submittingRef.current || finishedRef.current || Date.now() >= new Date(session.deadline).getTime()) return;
      const snapshot = answersRef.current;
      saveInFlightRef.current = true;
      setSaveState('saving');
      setSaveError('');
      try {
        await api(`/api/attempts/${encodeURIComponent(session.attemptId)}/answers`, { method: 'PUT', body: JSON.stringify({ answers: snapshot }) });
        savedAnswersRef.current = snapshot;
        if (!finishedRef.current) {
          writeLocalDraft(session.attemptId, answersRef.current, snapshot);
          setSaveState(sameAnswers(snapshot, answersRef.current) ? 'saved' : 'unsaved');
        }
      } catch (err) {
        if (!finishedRef.current) {
          setSaveError(errorMessage(err, 'Could not save your answers.'));
          setSaveState('error');
        }
      } finally { saveInFlightRef.current = false; }
    };
    saveTimerRef.current = window.setTimeout(() => void save(), 600);
    return () => window.clearTimeout(saveTimerRef.current);
  }, [session, answers, saveState, submitting, completed]);

  useEffect(() => {
    if (!session || completed) return;
    const updateTimer = () => {
      const seconds = Math.max(0, Math.ceil((new Date(session.deadline).getTime() - Date.now()) / 1000));
      setRemaining(seconds);
      if (seconds === 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void submit();
      }
    };
    updateTimer();
    const interval = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(interval);
  }, [session, completed, submit]);

  const updateAnswer = (questionId: string, answer: number | string) => {
    if (!session || submittingRef.current || Date.now() >= new Date(session.deadline).getTime()) return;
    const next = { ...answersRef.current, [questionId]: answer };
    answersRef.current = next;
    setAnswers(next);
    writeLocalDraft(session.attemptId, next, savedAnswersRef.current);
    setSaveState(saveInFlightRef.current ? 'saving' : 'unsaved');
    setSaveError('');
  };

  const formatTime = (seconds: number) => {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return `${hours > 0 ? `${hours}:` : ''}${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  };
  const answeredCount = session?.questions.filter(question => isAnswered(answers[question.id])).length || 0;
  const question = session?.questions[current];

  return <div className="min-h-screen bg-[#f5f8f6] text-slate-800">
    <header className="border-b border-slate-200 bg-white"><div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4 sm:px-8"><div className="flex min-w-0 items-center gap-3"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#075c45] text-white"><GraduationCap className="h-6 w-6" /></div><div className="min-w-0"><p className="truncate text-sm font-bold text-[#084d3b]">Kesia College of Nursing</p><p className="truncate text-xs text-slate-500">{session?.exam.title || 'Student examination portal'}</p></div></div>{session && !completed && <div className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold ${remaining <= 300 ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-800'}`}><Clock3 className="h-4 w-4" /><span className="font-mono" aria-label="Time remaining">{formatTime(remaining)}</span></div>}</div></header>
    {!session ? <main className="mx-auto max-w-2xl px-5 py-12 sm:py-20"><button onClick={() => navigate('/dashboard')} className="mb-6 flex items-center gap-2 text-sm font-semibold text-slate-500 hover:text-emerald-800"><ArrowLeft className="h-4 w-4" /> Back to dashboard</button><div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm sm:p-10"><div className="inline-flex rounded-xl bg-emerald-50 p-3 text-emerald-700"><BookOpen className="h-6 w-6" /></div><p className="mt-6 text-xs font-bold uppercase tracking-[0.16em] text-emerald-700">Before you begin</p><h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">Ready for your examination?</h1><p className="mt-3 text-sm leading-6 text-slate-500">Please read the following information before you start. Your timer begins when the examination starts.</p><ul className="mt-6 space-y-3 rounded-xl bg-slate-50 p-5 text-sm leading-6 text-slate-600"><li>• Navigate between questions using the question numbers or the previous and next buttons.</li><li>• Answers are saved to the server during your attempt. Check the save status before leaving.</li><li>• When time runs out, only answers saved on the server can be graded.</li><li>• Results are available on your dashboard after they are released.</li></ul>{error && <p role="alert" className="mt-5 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}<button onClick={() => void start()} disabled={starting || !examId} className="mt-6 flex w-full items-center justify-center gap-2 rounded-lg bg-[#075c45] px-5 py-3.5 text-sm font-semibold text-white hover:bg-[#064c39] disabled:opacity-50">{starting ? 'Starting examination…' : 'Start examination'} <ArrowRight className="h-4 w-4" /></button></div></main> : completed ? <main className="mx-auto max-w-xl px-5 py-20"><div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm sm:p-12"><CheckCircle2 className="mx-auto h-14 w-14 text-emerald-600" /><p className="mt-6 text-xs font-bold uppercase tracking-[0.16em] text-emerald-700">Submission received</p><h1 className="mt-2 text-3xl font-semibold text-slate-900">Examination submitted</h1><p className="mt-3 text-sm leading-6 text-slate-500">{submittedAfterDeadline ? 'Submission was received. If the deadline passed before the server processed it, only the server-saved draft was graded; unsaved local changes were not included.' : 'Submission was received. If it reached the server after the deadline, only the server-saved draft was graded.'} Your result is pending and will appear on your dashboard once released.</p><button onClick={() => navigate('/dashboard')} className="mt-7 rounded-lg bg-[#075c45] px-6 py-3 text-sm font-semibold text-white hover:bg-[#064c39]">Return to dashboard</button></div></main> : <main className="mx-auto max-w-7xl px-5 py-7 sm:px-8 sm:py-10">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-700">Examination in progress</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">{session.exam.title}</h1><p className="mt-1 text-sm text-slate-500">{session.exam.subject} · {answeredCount} of {session.questions.length} answered</p></div><button onClick={() => { if (window.confirm(`Submit your examination? You have answered ${answeredCount} of ${session.questions.length} questions.`)) void submit(); }} disabled={submitting} className="flex items-center gap-2 rounded-lg bg-[#075c45] px-5 py-3 text-sm font-semibold text-white hover:bg-[#064c39] disabled:opacity-50"><Send className="h-4 w-4" />{submitting ? 'Submitting…' : remaining === 0 ? 'Retry submission' : 'Submit exam'}</button></div>
      {error && <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"><AlertCircle className="h-4 w-4 shrink-0" /><span>{error} Please try submitting again.</span></div>}
      {draftNotice && <p role="alert" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">{draftNotice}</p>}
      {storageError && <p role="alert" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">Local backup is unavailable on this device. Check the server save status before leaving.</p>}
      <div role={saveState === 'error' ? 'alert' : 'status'} className={`mb-4 rounded-xl border p-4 text-sm ${saveState === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-slate-200 bg-white text-slate-600'}`}>
        {saveState === 'saved' ? 'Answers saved to server.' : saveState === 'saving' ? 'Saving answers to server…' : saveState === 'unsaved' ? 'Changes not yet saved to server.' : `Could not save answers to server: ${saveError}`}
        {saveState === 'error' && remaining > 0 && <button type="button" onClick={() => setSaveState('unsaved')} disabled={submitting} className="ml-2 font-semibold underline disabled:opacity-50">Retry saving</button>}
      </div>
      {remaining === 0 && <p className="mb-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-800">Time has expired. Only the server-saved draft can be graded; unsaved local changes will not be included. {submitting ? 'Submitting the saved draft…' : 'If submission did not complete, use the submit button to retry.'}</p>}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_280px]"><section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">{question ? <><div className="flex flex-wrap items-center justify-between gap-3"><span className="rounded-md bg-emerald-50 px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-emerald-800">Question {current + 1} of {session.questions.length}</span><span className="text-xs font-medium text-slate-400">{question.type === 'essay' ? 'Written response' : 'Choose one answer'}</span></div><h2 className="mt-7 whitespace-pre-wrap text-xl font-semibold leading-relaxed text-slate-900">{question.text}</h2>{question.type === 'essay' ? <div className="mt-7"><label htmlFor="essay-answer" className="mb-2 block text-sm font-semibold text-slate-700">Your answer</label><textarea id="essay-answer" value={typeof answers[question.id] === 'string' ? answers[question.id] : ''} onChange={event => updateAnswer(question.id, event.target.value)} disabled={submitting || remaining === 0} rows={10} placeholder="Write your answer here…" className="w-full resize-y rounded-xl border border-slate-300 p-4 text-sm leading-6 text-slate-800 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-50" /></div> : <fieldset disabled={submitting || remaining === 0} className="mt-7 space-y-3"><legend className="sr-only">Choose an answer</legend>{(question.options || []).map((option, index) => <label key={index} className={`flex cursor-pointer items-start gap-4 rounded-xl border p-4 text-sm transition ${answers[question.id] === index ? 'border-emerald-600 bg-emerald-50 text-emerald-900' : 'border-slate-200 text-slate-700 hover:border-emerald-300'}`}><input type="radio" name={`question-${question.id}`} checked={answers[question.id] === index} onChange={() => updateAnswer(question.id, index)} className="mt-1 accent-emerald-700" /><span className="font-semibold text-emerald-700">{String.fromCharCode(65 + index)}.</span><span className="leading-6">{option}</span></label>)}</fieldset>}<div className="mt-8 flex justify-between gap-3 border-t border-slate-100 pt-6"><button onClick={() => setCurrent(value => value - 1)} disabled={current === 0} className="flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40"><ArrowLeft className="h-4 w-4" /> Previous</button><button onClick={() => setCurrent(value => value + 1)} disabled={current === session.questions.length - 1} className="flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40">Next <ArrowRight className="h-4 w-4" /></button></div></> : <p className="text-sm text-slate-500">There are no questions in this examination. You may submit your attempt.</p>}</section>
      <aside className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><h2 className="font-semibold text-slate-900">Question navigator</h2><p className="mt-1 text-xs leading-5 text-slate-500">Select a number to go to that question.</p><div className="mt-5 grid grid-cols-5 gap-2">{session.questions.map((item, index) => <button key={item.id} onClick={() => setCurrent(index)} aria-label={`Question ${index + 1}${isAnswered(answers[item.id]) ? ', answered' : ', unanswered'}`} aria-current={current === index ? 'step' : undefined} className={`h-10 rounded-lg border text-sm font-semibold ${current === index ? 'border-[#075c45] bg-[#075c45] text-white' : isAnswered(answers[item.id]) ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-500 hover:border-emerald-300'}`}>{index + 1}</button>)}</div><div className="mt-6 flex flex-wrap gap-4 border-t border-slate-100 pt-4 text-xs text-slate-500"><span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#075c45]" />Current</span><span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm border border-emerald-200 bg-emerald-50" />Answered</span></div></aside></div>
    </main>}
  </div>;
}

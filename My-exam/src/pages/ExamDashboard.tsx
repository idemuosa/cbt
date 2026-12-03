import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, BookOpen, CheckCircle2, Clock3, GraduationCap, LogOut, NotebookText, Timer } from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import { api } from '@/src/lib/api';

type Exam = { id: string; title: string; subject: string; description: string; durationMinutes: number; totalQuestions: number };
type Result = { id: string; examId: string; examTitle: string; status: 'in-progress' | 'pending' | 'released'; score?: number; totalPossible?: number };

export default function ExamDashboard() {
  const { profile, logOut } = useAuth();
  const navigate = useNavigate();
  const [exams, setExams] = useState<Exam[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);
  const [logoutError, setLogoutError] = useState('');
  const matricNumber = (profile as (typeof profile & { matricNumber?: string }))?.matricNumber;

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    const [examResponse, resultResponse] = await Promise.allSettled([
      api<Exam[]>('/api/exams'), api<Result[]>('/api/results'),
    ]);
    const problems: string[] = [];
    if (examResponse.status === 'fulfilled') setExams(examResponse.value);
    else problems.push('Could not load examinations.');
    if (resultResponse.status === 'fulfilled') setResults(resultResponse.value);
    else problems.push('Could not load results.');
    setErrors(problems);
    setLoading(false);
  }, []);

  useEffect(() => { void loadDashboard(); }, [loadDashboard]);

  const handleLogout = async () => {
    try { await logOut(); navigate('/'); }
    catch { setLogoutError('Could not sign out. Please try again.'); }
  };

  const visibleResults = results.filter(result => result.status !== 'in-progress');
  return (
    <div className="min-h-screen bg-[#f5f8f6] text-slate-800">
      <header className="border-b border-emerald-900/10 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#075c45] text-white"><GraduationCap className="h-6 w-6" /></div>
            <div><p className="text-sm font-bold leading-tight text-[#084d3b] sm:text-base">Kesia College of Nursing</p><p className="mt-1 text-xs text-slate-500">Student examination portal</p></div>
          </div>
          <button onClick={() => void handleLogout()} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"><LogOut className="h-4 w-4" /> <span>Sign out</span></button>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-12">
        {logoutError && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-4 text-sm text-red-700">{logoutError}</p>}
        <section className="relative overflow-hidden rounded-2xl bg-[#075c45] px-6 py-8 text-white sm:px-10 sm:py-10">
          <div className="relative z-10 max-w-2xl"><p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-200">Student dashboard</p><h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Welcome, {profile?.displayName || 'Student'}</h1><p className="mt-3 max-w-xl text-sm leading-6 text-emerald-50/80">Your examinations and results, all in one place. Select an available assessment when you are ready to begin.</p>
            {(matricNumber || profile?.examNumber) && <div className="mt-6 flex flex-wrap gap-3 text-xs font-medium"><span className="rounded-full border border-white/20 bg-white/10 px-3 py-1.5">Matric number: {matricNumber || profile?.examNumber}</span></div>}
          </div><BookOpen aria-hidden="true" className="absolute -bottom-8 right-5 h-48 w-48 text-white/5 sm:right-16 sm:h-60 sm:w-60" />
        </section>
        {errors.length > 0 && <div role="alert" className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><span>{errors.join(' ')}</span><button onClick={() => void loadDashboard()} className="font-semibold underline">Try again</button></div>}
        <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_340px]">
          <section aria-labelledby="exams-heading">
            <div className="mb-5 flex items-end justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-700">Your assessments</p><h2 id="exams-heading" className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Available examinations</h2><p className="mt-1 text-sm text-slate-500">Review the details before starting your exam.</p></div></div>
            {loading ? <p className="rounded-xl bg-white p-6 text-sm text-slate-500">Loading examinations…</p> : exams.length === 0 ? <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center"><BookOpen className="mx-auto h-8 w-8 text-emerald-700/50" /><p className="mt-3 font-semibold text-slate-800">No examinations available</p><p className="mt-1 text-sm text-slate-500">Check back later for upcoming assessments.</p></div> : <div className="grid gap-4 sm:grid-cols-2">{exams.map(exam => <article key={exam.id} className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:border-emerald-300 hover:shadow-md"><div className="flex items-start justify-between gap-3"><span className="rounded-md bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">{exam.subject}</span><NotebookText className="h-5 w-5 text-emerald-700/50" /></div><h3 className="mt-4 text-lg font-semibold text-slate-900">{exam.title}</h3><p className="mt-2 flex-1 text-sm leading-6 text-slate-500">{exam.description}</p><div className="mt-5 flex flex-wrap gap-4 border-t border-slate-100 pt-4 text-xs font-medium text-slate-500"><span className="flex items-center gap-1.5"><Clock3 className="h-4 w-4" />{exam.durationMinutes} minutes</span><span className="flex items-center gap-1.5"><BookOpen className="h-4 w-4" />{exam.totalQuestions} questions</span></div><button onClick={() => navigate(`/exam/${encodeURIComponent(exam.id)}`)} className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-[#075c45] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#064c39]">View examination <ArrowRight className="h-4 w-4" /></button></article>)}</div>}
          </section>
          <section aria-labelledby="results-heading"><div className="mb-5"><p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-700">Your progress</p><h2 id="results-heading" className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Recent results</h2><p className="mt-1 text-sm text-slate-500">Results appear here after submission.</p></div><div className="rounded-2xl border border-slate-200 bg-white shadow-sm">{loading ? <p className="p-6 text-sm text-slate-500">Loading results…</p> : visibleResults.length === 0 ? <div className="p-6 text-sm leading-6 text-slate-500">No submitted results yet. Your results will appear here when available.</div> : <ul className="divide-y divide-slate-100">{visibleResults.map(result => <li key={result.id} className="p-5"><div className="flex items-start gap-3"><div className="rounded-lg bg-emerald-50 p-2 text-emerald-700">{result.status === 'released' ? <CheckCircle2 className="h-4 w-4" /> : <Timer className="h-4 w-4" />}</div><div className="min-w-0 flex-1"><p className="font-semibold text-slate-800">{result.examTitle}</p><p className="mt-1 text-xs font-medium text-slate-500">{result.status === 'released' ? 'Result released' : 'Awaiting review'}</p></div>{result.status === 'released' && result.score != null && <span className="whitespace-nowrap text-sm font-bold text-emerald-800">{result.score}{result.totalPossible != null ? ` / ${result.totalPossible}` : ''}</span>}</div></li>)}</ul>}</div><p className="mt-4 text-xs leading-5 text-slate-500">Scores are shown only after results have been released.</p></section>
        </div>
      </main>
      <footer className="mx-auto max-w-7xl px-5 pb-8 text-xs text-slate-400 sm:px-8">Kesia College of Nursing · Student examination portal</footer>
    </div>
  );
}

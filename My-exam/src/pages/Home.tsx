import React, { useEffect, useState } from 'react';
import { useAuth } from '@/src/context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/lib/ui/button';
import { Input } from '@/lib/ui/input';
import { ArrowRight, BookOpen, GraduationCap, ShieldCheck, Stethoscope } from 'lucide-react';
import { toast } from 'sonner';

export default function Home() {
  const { signIn, loginWithExamNumber, user, profile, loading, authError } = useAuth();
  const [matricNumber, setMatricNumber] = useState('');
  const [isStaffLogin, setIsStaffLogin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (user && profile && !loading) {
      navigate(profile.role === 'admin' ? '/admin' : '/dashboard', { replace: true });
    }
  }, [user, profile, loading, navigate]);

  const handleStudentLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!matricNumber.trim()) {
      toast.error('Please enter your matric number.');
      return;
    }
    setSubmitting(true);
    try {
      await loginWithExamNumber(matricNumber.trim());
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to sign in. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStaffLogin = async () => {
    setSubmitting(true);
    try {
      await signIn();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to sign in. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f7f9f5] text-[#173e32] flex flex-col">
      <header className="border-b border-[#dfe9e0] bg-white/80">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#174f3d] text-white"><Stethoscope className="h-6 w-6" /></div>
            <div><p className="text-sm font-extrabold leading-tight tracking-tight sm:text-base">KESIA COLLEGE</p><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#6b8277]">of Nursing</p></div>
          </div>
          <span className="hidden text-xs font-semibold uppercase tracking-[0.16em] text-[#7a9084] sm:block">Examination portal</span>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-7xl flex-1 items-center gap-12 px-5 py-12 sm:px-8 lg:grid-cols-[1fr_440px] lg:gap-20 lg:py-20">
        <section className="max-w-2xl">
          <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-[#d5e6d9] bg-[#eaf3e9] px-4 py-2 text-xs font-bold uppercase tracking-[0.14em] text-[#397055]"><span className="h-2 w-2 rounded-full bg-[#65a576]" /> Kesia College of Nursing</div>
          <h1 className="text-5xl font-bold leading-[1.08] tracking-[-0.045em] sm:text-6xl xl:text-7xl">Your journey to <span className="text-[#699b79]">excellence</span> starts here.</h1>
          <p className="mt-6 max-w-lg text-base leading-7 text-[#6a8075] sm:text-lg">Welcome to your examination portal. Sign in to access your assessments and take the next step in your nursing education.</p>
          <div className="mt-10 flex flex-wrap gap-x-8 gap-y-5 border-t border-[#dfe9e0] pt-7">
            <div className="flex items-center gap-3"><span className="rounded-xl bg-[#e5f0e6] p-2.5"><BookOpen className="h-5 w-5 text-[#4c8765]" /></span><span className="text-sm font-semibold">Online assessments</span></div>
            <div className="flex items-center gap-3"><span className="rounded-xl bg-[#e5f0e6] p-2.5"><GraduationCap className="h-5 w-5 text-[#4c8765]" /></span><span className="text-sm font-semibold">Student portal</span></div>
          </div>
        </section>

        <section className="rounded-[28px] border border-[#e1eae1] bg-white p-6 shadow-[0_20px_70px_rgba(33,78,53,0.08)] sm:p-9">
          <div className="mb-7 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#eaf4eb] text-[#39805a]">{isStaffLogin ? <ShieldCheck className="h-6 w-6" /> : <GraduationCap className="h-6 w-6" />}</div>
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.16em] text-[#7ca28a]">{isStaffLogin ? 'Staff access' : 'Student access'}</p>
          <h2 className="text-3xl font-bold tracking-tight">{isStaffLogin ? 'Admin sign in' : 'Welcome back'}</h2>
          <p className="mt-2 text-sm leading-6 text-[#819187]">{isStaffLogin ? 'Sign in with your authorised Google account to access the admin portal.' : 'Enter your matric number to continue to your dashboard.'}</p>
          {authError && <p role="alert" className="mt-5 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{authError}</p>}
          {isStaffLogin ? (
            <Button onClick={handleStaffLogin} disabled={loading || submitting} className="mt-8 h-14 w-full rounded-xl bg-[#19543f] text-sm font-bold text-white hover:bg-[#123f30]">Continue with Google <ArrowRight className="ml-2 h-4 w-4" /></Button>
          ) : (
            <form onSubmit={handleStudentLogin} className="mt-8">
              <label htmlFor="matric-number" className="mb-2 block text-sm font-bold">Matric number</label>
              <Input id="matric-number" value={matricNumber} onChange={event => setMatricNumber(event.target.value)} placeholder="Enter your matric number" autoComplete="username" className="h-14 rounded-xl border-[#dce8df] bg-[#fbfcfa] px-4 text-base placeholder:text-[#a7b4aa]" />
              <Button type="submit" disabled={loading || submitting} className="mt-4 h-14 w-full rounded-xl bg-[#19543f] text-sm font-bold text-white hover:bg-[#123f30]">Continue to dashboard <ArrowRight className="ml-2 h-4 w-4" /></Button>
            </form>
          )}
          <div className="mt-8 border-t border-[#edf1ed] pt-6 text-center text-sm text-[#819187]">{isStaffLogin ? 'Are you a student?' : 'Are you a staff member?'}{' '}<button type="button" onClick={() => setIsStaffLogin(!isStaffLogin)} className="font-bold text-[#2f7953] hover:underline">{isStaffLogin ? 'Student sign in' : 'Admin sign in'}</button></div>
        </section>
      </main>
      <footer className="border-t border-[#e1ebe2] px-5 py-6 text-center text-xs text-[#91a298]">Kesia College of Nursing &bull; Examination Portal</footer>
    </div>
  );
}

import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, User, signInWithPopup, GoogleAuthProvider, signOut, signInWithCustomToken } from 'firebase/auth';
import { auth } from '@/src/lib/firebase';
import { api } from '@/src/lib/api';
import { UserProfile, Candidate } from '@/src/types';

type PortalProfile = UserProfile & { matricNumber?: string };
type Me = { role: 'admin' | 'student'; fullName: string; matricNumber?: string };

interface AuthContextType {
  user: User | null;
  profile: PortalProfile | null;
  candidate: Candidate | null;
  loading: boolean;
  authError: string | null;
  signIn: () => Promise<void>;
  loginWithExamNumber: (examNumber: string) => Promise<void>;
  logOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<PortalProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const expectedRole = useRef<Me['role'] | null>(null);
  const pending = useRef<{ uid: string; promise: Promise<void> } | null>(null);

  const syncProfile = (firebaseUser: User): Promise<void> => {
    if (pending.current?.uid === firebaseUser.uid) return pending.current.promise;
    const role = expectedRole.current;
    setLoading(true);
    const promise = (async () => {
      try {
        const me = await api<Me>('/api/me');
        if (me.role !== 'admin' && me.role !== 'student') throw new Error('Your account is not authorised to access this portal.');
        if (role && me.role !== role) {
          throw new Error(role === 'admin' ? 'This Google account is not authorised for staff access.' : 'This account is not authorised for student access.');
        }
        if (auth.currentUser?.uid !== firebaseUser.uid) return;
        setUser(firebaseUser);
        setProfile({
          uid: firebaseUser.uid,
          email: firebaseUser.email || '',
          displayName: me.fullName,
          role: me.role,
          createdAt: firebaseUser.metadata.creationTime || new Date().toISOString(),
          ...(me.matricNumber ? { matricNumber: me.matricNumber, examNumber: me.matricNumber } : {}),
        });
        setAuthError(null);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unable to authenticate. Please try again.';
        setAuthError(message);
        setUser(null);
        setProfile(null);
        if (auth.currentUser?.uid === firebaseUser.uid) await signOut(auth);
        throw error;
      } finally {
        setLoading(false);
        if (pending.current?.uid === firebaseUser.uid) pending.current = null;
      }
    })();
    pending.current = { uid: firebaseUser.uid, promise };
    return promise;
  };

  useEffect(() => {
    return onAuthStateChanged(auth, (firebaseUser) => {
      if (firebaseUser) {
        // An explicit sign-in validates the requested role before exposing the session.
        if (!expectedRole.current) void syncProfile(firebaseUser).catch(() => {});
      } else {
        setUser(null);
        setProfile(null);
        setLoading(false);
      }
    });
  }, []);

  const signIn = async () => {
    expectedRole.current = 'admin';
    setAuthError(null);
    try {
      const result = await signInWithPopup(auth, new GoogleAuthProvider());
      await syncProfile(result.user);
    } finally {
      expectedRole.current = null;
    }
  };

  const loginWithExamNumber = async (matricNumber: string) => {
    expectedRole.current = 'student';
    setAuthError(null);
    try {
      const { customToken } = await api<{ customToken: string }>('/api/auth/student', {
        method: 'POST',
        body: JSON.stringify({ matricNumber: matricNumber.trim() }),
      });
      const result = await signInWithCustomToken(auth, customToken);
      await syncProfile(result.user);
    } finally {
      expectedRole.current = null;
    }
  };

  const logOut = async () => {
    await signOut(auth);
  };

  return (
    <AuthContext.Provider value={{ user, profile, candidate: null, loading, authError, signIn, loginWithExamNumber, logOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

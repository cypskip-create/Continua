import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, useRef } from 'react';
import { User, Session } from '@/integrations/continua/identityTypes';
import { supabase,restoreBrowserSession,clearBrowserSessionCookie,observeSessionSecurity } from '@/integrations/continua/browserClient';
import {queryClient} from '@/lib/queryClient';
import {clearPrivateSessionCache} from '@/lib/privateSessionCache';
import {signupAcknowledgement} from '@/lib/legalPolicy';
import {isPublishedQuery} from '@/lib/researchCache';
import {sessionRestoreMessage} from '@/lib/accountAccess';
import {restoreAccount} from '@/lib/restoreAccount';

function clearAccountQueries(){
 void queryClient.cancelQueries();
 queryClient.removeQueries({predicate:query=>!isPublishedQuery(query.queryKey)});
 queryClient.getMutationCache().clear();
}

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  recoveryMode: boolean;
  mfaPending: boolean;
  initializationError: string | null;
  retrySession: () => void;
  signUp: (email: string, password: string, fullName: string, acknowledgement:{adult:boolean;terms:boolean},captchaToken?:string) => Promise<{ error: any; session: Session | null }>;
  signIn: (email: string, password: string,captchaToken?:string) => Promise<{ error: any; session: Session | null }>;
  signOut: () => Promise<void>;
  resetPassword: (email: string,captchaToken?:string) => Promise<{ error: any }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [recoveryMode,setRecoveryMode]=useState(false);
  const [mfaPending,setMfaPending]=useState(false);
  const [initializationError,setInitializationError]=useState<string|null>(null);
  const [restoreAttempt,setRestoreAttempt]=useState(0);
  const owner=useRef<string|null>(null);
  const verifiedSession=useRef<Session|null>(null);

  useEffect(() => {
    let bootstrapping=true,active=true;
    setLoading(!verifiedSession.current||verifiedSession.current.expires_at*1000<=Date.now());setInitializationError(null);
    const stopSecurity=observeSessionSecurity(state=>{if(active){setMfaPending(state.mfaPending);setRecoveryMode(state.recoveryMode);}});
    // Set up auth state listener
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if(event==='SESSION_UNAVAILABLE'){setInitializationError(sessionRestoreMessage({status:503}));setSession(null);setUser(null);setLoading(false);return;}
        verifiedSession.current=session;
        if(session||event==='SIGNED_OUT')setInitializationError(null);
        const next=session?.user.id??null;
        if((owner.current&&owner.current!==next)||event==='SIGNED_OUT'){
          clearAccountQueries();
          try{clearPrivateSessionCache(localStorage);clearPrivateSessionCache(sessionStorage);}catch{/* Storage may be unavailable. */}
          window.dispatchEvent(new Event('continua:session-cleared'));
        }
        owner.current=next;
        if(event==='PASSWORD_RECOVERY')setRecoveryMode(true);
        if(event==='SIGNED_OUT')setRecoveryMode(false);
        setSession(session);
        setUser(session?.user ?? null);
        if(!bootstrapping)setLoading(false);
      }
    );

    // Recovery/OAuth exchanges can consume one-use values: never replay them.
    const callbackPending=/[?&#](?:token|recovery_token|neon_auth_session_verifier)=/.test(window.location.search+window.location.hash);
    const restore=callbackPending?restoreBrowserSession:()=>restoreAccount(restoreBrowserSession,()=>active);
    void restore().then(()=>supabase.auth.getSession()).then(({data,error})=>{
      if(error)throw error;
      if(!active)return;verifiedSession.current=data.session;setSession(data.session);setUser(data.session?.user??null);owner.current=data.session?.user.id??null;
    }).catch(error=>{if(active)setInitializationError(sessionRestoreMessage(error));}).finally(()=>{bootstrapping=false;if(active)setLoading(false);});
    return () => {active=false;stopSecurity();subscription.unsubscribe();};
  }, [restoreAttempt]);

  useEffect(()=>{
    if(!initializationError)return;
    let lastAttempt=0;
    const recover=()=>{if(document.visibilityState!=='visible'||Date.now()-lastAttempt<15000)return;lastAttempt=Date.now();setRestoreAttempt(value=>value+1);};
    window.addEventListener('online',recover);document.addEventListener('visibilitychange',recover);
    return()=>{window.removeEventListener('online',recover);document.removeEventListener('visibilitychange',recover);};
  },[initializationError]);

  const signUp = async (email: string, password: string, fullName: string, acknowledgement:{adult:boolean;terms:boolean},captchaToken?:string) => {
    const legal=signupAcknowledgement(acknowledgement.adult,acknowledgement.terms);
    const redirectUrl = `${window.location.origin}/`;
    
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: redirectUrl,
        captchaToken,
        data: {
          full_name: fullName,
          ...legal,
        }
      }
    });
    return { error, session: data.session };
  };

  const signIn = async (email: string, password: string,captchaToken?:string) => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
      options:{captchaToken},
    });
    if (data.session) {
      setSession(data.session);
      setUser(data.session.user);
      setLoading(false);
    }
    return { error, session: data.session };
  };

  const signOut = async () => {
    await clearBrowserSessionCookie();
    const {error}=await supabase.auth.signOut({scope:'local'});
    if(error)throw error;
    clearAccountQueries();
    try{clearPrivateSessionCache(localStorage);clearPrivateSessionCache(sessionStorage);}catch{/* Optional storage. */}
  };

  const resetPassword = async (email: string,captchaToken?:string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth`,
      captchaToken,
    });
    return { error };
  };

  const retrySession = useCallback(() => setRestoreAttempt(value => value + 1), []);

  const value = useMemo(() => ({
    user,
    session,
    loading,
    recoveryMode,
    mfaPending,
    initializationError,
    retrySession,
    signUp,
    signIn,
    signOut,
    resetPassword,
  }), [user, session, loading, recoveryMode, mfaPending, initializationError, retrySession]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

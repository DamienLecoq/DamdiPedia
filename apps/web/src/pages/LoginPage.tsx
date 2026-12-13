import type { AuthError } from '@supabase/supabase-js';
import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useAuth } from '../auth/auth-context';
import { Problem } from '../components/common';
import { Logo } from '../components/Logo';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { useServices } from '../services';
import { authText } from '../texts/app';

type Step = { name: 'email' } | { name: 'code'; email: string };

function describeAuthError(error: AuthError, step: Step['name']): string {
  if (error.code === 'over_email_send_rate_limit' || error.status === 429) {
    return authText.tooManyRequests;
  }
  return step === 'email' ? authText.cannotSend : authText.wrongCode;
}

export function LoginPage() {
  const auth = useAuth();
  const location = useLocation();
  const { supabase } = useServices();
  const [step, setStep] = useState<Step>({ name: 'email' });
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (auth.status === 'signed-in') {
    const from = (location.state as { from?: unknown } | null)?.from;
    return <Navigate to={typeof from === 'string' ? from : '/'} replace />;
  }

  async function sendCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const address = email.trim();
    if (!address) return;
    setBusy(true);
    setProblem(null);
    // Accounts are created in the Supabase dashboard: no sign-up from the app (docs/decisions.md).
    const { error } = await supabase.auth.signInWithOtp({
      email: address,
      options: { shouldCreateUser: false },
    });
    setBusy(false);
    if (error) {
      setProblem(describeAuthError(error, 'email'));
      return;
    }
    setCode('');
    setStep({ name: 'code', email: address });
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step.name !== 'code') return;
    setBusy(true);
    setProblem(null);
    const { error } = await supabase.auth.verifyOtp({
      email: step.email,
      token: code.trim(),
      type: 'email',
    });
    setBusy(false);
    if (error) setProblem(describeAuthError(error, 'code'));
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="flex w-full max-w-md flex-col gap-6 rounded-2xl border-2 border-border bg-card p-8">
        <Logo />
        <h1 className="text-[28px] font-extrabold">{authText.title}</h1>

        {step.name === 'email' ? (
          <form className="flex flex-col gap-4" onSubmit={(event) => void sendCode(event)}>
            <label htmlFor="email" className="text-[15px] font-extrabold text-sidebar-foreground">
              {authText.emailLabel}
            </label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
            <Button type="submit" disabled={busy || !email.trim()}>
              {busy ? authText.sending : authText.sendCode}
            </Button>
          </form>
        ) : (
          <form className="flex flex-col gap-4" onSubmit={(event) => void verifyCode(event)}>
            <p className="text-muted-foreground">
              {authText.codeSentTo} <span className="font-bold text-foreground">{step.email}</span>.{' '}
              {authText.codeValidity}
            </p>
            <label htmlFor="code" className="text-[15px] font-extrabold text-sidebar-foreground">
              {authText.codeLabel}
            </label>
            <Input
              id="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={10}
              required
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
              className="text-center text-2xl font-bold tracking-[0.3em]"
            />
            <Button type="submit" disabled={busy || code.length < 6}>
              {busy ? authText.verifying : authText.signIn}
            </Button>
            <Button
              variant="link"
              className="self-start"
              onClick={() => {
                setStep({ name: 'email' });
                setProblem(null);
              }}
            >
              {authText.changeEmail}
            </Button>
          </form>
        )}

        {problem && <Problem>{problem}</Problem>}
      </div>
    </main>
  );
}

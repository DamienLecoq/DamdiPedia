import type { AiTestResponse } from '@damdipedia/shared';
import { useState } from 'react';
import { useAuth } from '../auth/auth-context';
import { Button } from '../components/ui/button';
import { ApiError } from '../lib/api';
import { useServices } from '../services';

type AiTestState =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'done'; result: AiTestResponse }
  | { status: 'failed'; message: string };

export function SettingsPage() {
  const auth = useAuth();
  const { supabase, api } = useServices();
  const [aiTest, setAiTest] = useState<AiTestState>({ status: 'idle' });

  const email = auth.status === 'signed-in' ? auth.session.user.email : undefined;

  async function runAiTest() {
    setAiTest({ status: 'running' });
    try {
      setAiTest({ status: 'done', result: await api.aiTest() });
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'Erreur inattendue.';
      setAiTest({ status: 'failed', message });
    }
  }

  return (
    <>
      <h1 className="text-[34px] font-extrabold tracking-[-0.3px]">Réglages</h1>

      <section
        aria-labelledby="compte"
        className="flex flex-col gap-4 rounded-2xl border-2 border-border bg-card p-7"
      >
        <h2 id="compte" className="text-[22px] font-extrabold">
          Compte
        </h2>
        <p className="text-muted-foreground">
          Connecté avec <span className="font-bold text-foreground">{email ?? '—'}</span>
        </p>
        <Button
          variant="outline"
          className="self-start"
          onClick={() => void supabase.auth.signOut()}
        >
          Se déconnecter
        </Button>
      </section>

      <section
        aria-labelledby="ia"
        className="flex flex-col gap-4 rounded-2xl border-2 border-border bg-card p-7"
      >
        <h2 id="ia" className="text-[22px] font-extrabold">
          IA
        </h2>
        <p className="text-muted-foreground">
          Vérifie que le serveur de l’app joint bien Gemini. Le test utilise un appel de ton quota
          gratuit.
        </p>
        <Button
          className="self-start"
          disabled={aiTest.status === 'running'}
          onClick={() => void runAiTest()}
        >
          {aiTest.status === 'running' ? 'Test en cours…' : 'Tester l’IA'}
        </Button>
        <div role="status">
          {aiTest.status === 'done' && (
            <div className="rounded-xl border-2 border-[#2c5a3a] bg-[#14261b] p-4">
              <p>{aiTest.result.text}</p>
              <p className="mt-2 text-sm text-muted-foreground">Modèle : {aiTest.result.model}</p>
            </div>
          )}
          {aiTest.status === 'failed' && (
            <p className="rounded-xl border-2 border-destructive-border bg-destructive-surface p-4 text-destructive">
              {aiTest.message}
            </p>
          )}
        </div>
      </section>
    </>
  );
}

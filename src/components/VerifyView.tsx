import React, { useState } from 'react';
import { Bell, CheckCircle2, Palette, ShieldCheck } from 'lucide-react';
import { generateZkProof, verifyZkProof, ZkProofRecord } from '../lib/crypto';
import { THEME_OPTIONS } from '../lib/seedData';
import { ThemeId } from '../lib/types';

interface VerifyViewProps {
  theme: ThemeId;
  onChangeTheme: (theme: ThemeId) => void;
  existingProof: ZkProofRecord | null;
  onPublishProof: (proof: ZkProofRecord) => Promise<void>;
  pushEnabled: boolean;
  onTogglePush: () => Promise<void>;
}

export const VerifyView: React.FC<VerifyViewProps> = ({
  theme,
  onChangeTheme,
  existingProof,
  onPublishProof,
  pushEnabled,
  onTogglePush,
}) => {
  const [attribute, setAttribute] = useState('Unique Human · Age 18+');
  const [secretInput, setSecretInput] = useState('');
  const [generating, setGenerating] = useState(false);
  const [verifiedState, setVerifiedState] = useState<boolean | null>(null);
  const [activeProof, setActiveProof] = useState<ZkProofRecord | null>(existingProof);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secretInput.trim()) return;
    setGenerating(true);
    try {
      const proof = await generateZkProof(secretInput.trim(), attribute);
      setActiveProof(proof);
      setSecretInput('');
      const ok = await verifyZkProof(proof);
      setVerifiedState(ok);
      await onPublishProof(proof);
    } finally {
      setGenerating(false);
    }
  };

  const handleVerify = async () => {
    if (!activeProof) return;
    const ok = await verifyZkProof(activeProof);
    setVerifiedState(ok);
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-8 md:px-10">
      <div className="mx-auto max-w-4xl">
        <header className="border-b pb-6" style={{ borderColor: 'var(--kith-border)' }}>
          <h1 className="font-display text-2xl font-semibold tracking-tight">Verify & Privacy</h1>
          <p className="mt-1.5 text-sm" style={{ color: 'var(--kith-text-secondary)' }}>
            Generate a private cryptographic verification proof, customize your theme, and manage real-time alerts.
          </p>
        </header>

        {/* Zero-Knowledge Verification */}
        <section
          className="mt-7 rounded-xl p-6"
          style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)' }}
        >
          <div className="flex items-center gap-2 font-display text-base font-semibold">
            <ShieldCheck className="h-4 w-4" style={{ color: 'var(--kith-accent)' }} />
            Zero-knowledge profile commitment
          </div>
          <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--kith-text-secondary)' }}>
            Creates a salted SHA-256 Fiat-Shamir commitment in your browser. Your private passphrase never leaves this device; only the public commitment and challenge transcript are shared.
          </p>

          <form onSubmit={handleGenerate} className="mt-5 grid gap-3 sm:grid-cols-3">
            <select
              value={attribute}
              onChange={(e) => setAttribute(e.target.value)}
              className="rounded-lg px-3 py-2 text-xs outline-none"
              style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
            >
              <option>Unique Human · Age 18+</option>
              <option>Verified Community Member</option>
              <option>Student / Creator Domain</option>
            </select>
            <input
              type="password"
              value={secretInput}
              onChange={(e) => setSecretInput(e.target.value)}
              placeholder="Private phrase (never uploaded)"
              className="rounded-lg px-3 py-2 text-xs outline-none"
              style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
            />
            <button
              type="submit"
              disabled={generating || !secretInput.trim()}
              className="rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap disabled:opacity-40"
              style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
            >
              {generating ? 'Generating…' : 'Generate & publish proof'}
            </button>
          </form>

          {activeProof && (
            <div
              className="mt-5 rounded-lg p-4 text-xs"
              style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{activeProof.attributeLabel}</span>
                <button
                  type="button"
                  onClick={() => void handleVerify()}
                  className="text-xs font-medium hover:underline"
                  style={{ color: 'var(--kith-accent)' }}
                >
                  Verify transcript
                </button>
              </div>
              <div className="mt-3 space-y-1.5 font-mono text-[11px] break-all" style={{ color: 'var(--kith-text-muted)' }}>
                <div>commitment: {activeProof.commitment}</div>
                <div>challenge: {activeProof.challenge}</div>
                <div>response: {activeProof.response}</div>
              </div>
              {verifiedState !== null && (
                <div className="mt-3 flex items-center gap-1.5 font-medium" style={{ color: verifiedState ? 'var(--kith-accent)' : 'var(--kith-danger)' }}>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {verifiedState ? 'Transcript mathematically verified.' : 'Transcript check failed.'}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Custom Themes */}
        <section
          className="mt-7 rounded-xl p-6"
          style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)' }}
        >
          <div className="flex items-center gap-2 font-display text-base font-semibold">
            <Palette className="h-4 w-4" style={{ color: 'var(--kith-accent)' }} />
            Appearance & custom themes
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {THEME_OPTIONS.map((opt) => {
              const selected = theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeTheme(opt.id)}
                  className="rounded-lg p-4 text-left transition-colors"
                  style={{
                    background: 'var(--kith-bg)',
                    border: selected ? '1px solid var(--kith-accent)' : '1px solid var(--kith-border)',
                  }}
                >
                  <div className="flex items-center gap-2">
                    <span className="h-4 w-4 rounded-full" style={{ background: opt.bg, border: '1px solid var(--kith-border)' }} />
                    <span className="h-4 w-4 rounded-full" style={{ background: opt.swatch }} />
                  </div>
                  <div className="mt-3 font-display text-sm font-semibold">{opt.name}</div>
                  <div className="mt-0.5 text-[11px]" style={{ color: 'var(--kith-text-muted)' }}>
                    {opt.note}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Push Notifications */}
        <section
          className="mt-7 flex flex-wrap items-center justify-between gap-4 rounded-xl p-6"
          style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)' }}
        >
          <div>
            <div className="flex items-center gap-2 font-display text-base font-semibold">
              <Bell className="h-4 w-4" style={{ color: 'var(--kith-accent)' }} />
              Real-time push notifications
            </div>
            <p className="mt-1 text-xs" style={{ color: 'var(--kith-text-secondary)' }}>
              Receive browser alerts for new encrypted messages, friend requests, tips, and game turns.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onTogglePush()}
            className="rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap"
            style={{
              background: pushEnabled ? 'var(--kith-accent-soft)' : 'var(--kith-accent)',
              color: pushEnabled ? 'var(--kith-accent)' : 'var(--kith-accent-ink)',
            }}
          >
            {pushEnabled ? 'Notifications enabled' : 'Enable alerts'}
          </button>
        </section>
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import { Check, Copy, MessageSquare, RefreshCw, ShieldCheck, Sparkles, UserPlus, Users } from 'lucide-react';
import { MatchCandidate, MatchResult } from '../lib/types';

interface MatchViewProps {
  isSignedIn: boolean;
  onSignIn: () => Promise<void>;
  currentUserName: string;
  userBio: string;
  userInterests: string[];
  userLookingFor: 'friends' | 'dating' | 'both' | 'gaming';
  onUpdateProfile: (bio: string, interests: string[], lookingFor: 'friends' | 'dating' | 'both' | 'gaming') => Promise<void>;
  candidates: MatchCandidate[];
  loadingDirectory: boolean;
  onRefreshDirectory: () => Promise<void>;
  connectedIds: string[];
  onConnect: (candidate: MatchCandidate, icebreaker?: string) => Promise<void>;
  onMessageIcebreaker: (candidateName: string, icebreaker: string) => Promise<void>;
}

export const MatchView: React.FC<MatchViewProps> = ({
  isSignedIn,
  onSignIn,
  currentUserName,
  userBio,
  userInterests,
  userLookingFor,
  onUpdateProfile,
  candidates,
  loadingDirectory,
  onRefreshDirectory,
  connectedIds,
  onConnect,
  onMessageIcebreaker,
}) => {
  const [bioDraft, setBioDraft] = useState(userBio);
  const [interestInput, setInterestInput] = useState(userInterests.join(', '));
  const [intent, setIntent] = useState(userLookingFor);
  const [matches, setMatches] = useState<MatchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const handleSave = async () => {
    const parsed = interestInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);
    await onUpdateProfile(bioDraft.trim(), parsed, intent);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2000);
  };

  const copyInviteLink = () => {
    const url = window.location.origin;
    void navigator.clipboard.writeText(url);
    setCopiedInvite(true);
    window.setTimeout(() => setCopiedInvite(false), 2000);
  };

  const runAiMatchmaking = async () => {
    if (candidates.length === 0) {
      setError('Invite at least one real member to Kith before running AI matchmaking.');
      return;
    }
    setLoading(true);
    setError(null);
    const parsed = interestInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);
    try {
      const resp = await fetch('/api/matchmaking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userBio: bioDraft,
          interests: parsed,
          lookingFor: intent,
          candidates: candidates.map((c) => ({
            id: c.id,
            displayName: c.displayName,
            bio: c.bio,
            interests: c.interests,
            lookingFor: c.lookingFor,
          })),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Matchmaking could not run right now.');
      }
      setMatches(Array.isArray(data.matches) ? data.matches : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach matchmaking service.');
    } finally {
      setLoading(false);
    }
  };

  const matchMap = new Map(matches.map((m) => [m.id, m]));
  const ordered = [...candidates].sort((a, b) => {
    const ma = matchMap.get(a.id)?.compatibility ?? 0;
    const mb = matchMap.get(b.id)?.compatibility ?? 0;
    return mb - ma;
  });

  return (
    <div className="h-full overflow-y-auto px-6 py-8 md:px-10">
      <div className="mx-auto max-w-5xl">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-6" style={{ borderColor: 'var(--kith-border)' }}>
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight">Friends & Match</h1>
            <p className="mt-1.5 max-w-2xl text-sm" style={{ color: 'var(--kith-text-secondary)' }}>
              Real people only—zero bots or placeholder profiles. Sign in to publish your profile and meet real members on Kith.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={copyInviteLink}
              className="flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium whitespace-nowrap"
              style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
            >
              {copiedInvite ? <Check className="h-3.5 w-3.5" style={{ color: 'var(--kith-accent)' }} /> : <Copy className="h-3.5 w-3.5" />}
              {copiedInvite ? 'Invite link copied' : 'Copy invite link'}
            </button>
            {isSignedIn && (
              <button
                type="button"
                onClick={() => void onRefreshDirectory()}
                disabled={loadingDirectory}
                className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap disabled:opacity-50"
                style={{ background: 'var(--kith-surface-elevated)', color: 'var(--kith-text-secondary)' }}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingDirectory ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            )}
          </div>
        </header>

        {/* Your profile tuning */}
        <section
          className="mt-7 rounded-xl p-6"
          style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)' }}
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium" style={{ color: 'var(--kith-text)' }}>
              Your public profile · {isSignedIn ? `${currentUserName} (visible to real members)` : 'Sign in to appear in directory'}
            </span>
            {!isSignedIn && (
              <button
                type="button"
                onClick={() => void onSignIn()}
                className="rounded-md px-3 py-1.5 font-semibold whitespace-nowrap"
                style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
              >
                Sign in with Google
              </button>
            )}
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <label className="block text-xs font-medium" style={{ color: 'var(--kith-text-secondary)' }}>
                About you
              </label>
              <textarea
                rows={3}
                value={bioDraft}
                onChange={(e) => setBioDraft(e.target.value)}
                placeholder="Share a bit about what makes a good hangout or conversation for you..."
                className="mt-2 w-full rounded-lg px-3.5 py-2.5 text-sm outline-none"
                style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
              />
            </div>
            <div className="flex flex-col justify-between gap-4">
              <div>
                <label className="block text-xs font-medium" style={{ color: 'var(--kith-text-secondary)' }}>
                  Interests (comma separated)
                </label>
                <input
                  value={interestInput}
                  onChange={(e) => setInterestInput(e.target.value)}
                  placeholder="Music, trivia, walking, cooking, indie film"
                  className="mt-2 w-full rounded-lg px-3.5 py-2 text-sm outline-none"
                  style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 rounded-lg p-1" style={{ background: 'var(--kith-bg)' }}>
                  {(['friends', 'dating', 'both', 'gaming'] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setIntent(opt)}
                      className="rounded-md px-3 py-1.5 text-xs font-medium capitalize whitespace-nowrap transition-colors"
                      style={{
                        background: intent === opt ? 'var(--kith-surface-elevated)' : 'transparent',
                        color: intent === opt ? 'var(--kith-text)' : 'var(--kith-text-muted)',
                      }}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSave()}
                    disabled={!isSignedIn}
                    className="rounded-lg px-3.5 py-2 text-xs font-medium whitespace-nowrap disabled:opacity-40"
                    style={{ background: 'var(--kith-surface-elevated)', color: 'var(--kith-text)' }}
                  >
                    {savedNotice ? 'Saved' : 'Save profile'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void runAiMatchmaking()}
                    disabled={loading || candidates.length === 0}
                    className="flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap transition-opacity disabled:opacity-40"
                    style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {loading ? 'Finding matches…' : 'Find best matches'}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {error && (
            <p className="mt-4 text-xs" style={{ color: 'var(--kith-warn)' }}>
              {error}
            </p>
          )}
        </section>

        {/* Real community directory */}
        {!isSignedIn ? (
          <section
            className="mt-8 flex flex-col items-center justify-center rounded-xl px-6 py-14 text-center"
            style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)' }}
          >
            <Users className="mb-3 h-7 w-7" style={{ color: 'var(--kith-accent)' }} />
            <h2 className="font-display text-lg font-semibold">Sign in to meet real people</h2>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed" style={{ color: 'var(--kith-text-secondary)' }}>
              To protect everyone’s privacy, the real member directory is only visible to signed-in accounts. Zero placeholder profiles are shown.
            </p>
            <button
              type="button"
              onClick={() => void onSignIn()}
              className="mt-5 rounded-lg px-5 py-2.5 text-xs font-semibold whitespace-nowrap"
              style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
            >
              Continue with Google
            </button>
          </section>
        ) : ordered.length === 0 ? (
          <section
            className="mt-8 flex flex-col items-center justify-center rounded-xl px-6 py-14 text-center"
            style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)' }}
          >
            <Users className="mb-3 h-7 w-7" style={{ color: 'var(--kith-accent)' }} />
            <h2 className="font-display text-lg font-semibold">You’re the first real member here</h2>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed" style={{ color: 'var(--kith-text-secondary)' }}>
              Your profile is live in the real member directory. Share your invite link with friends—anyone who signs in will appear right here automatically for live chat and AI matchmaking.
            </p>
            <button
              type="button"
              onClick={copyInviteLink}
              className="mt-5 flex items-center gap-2 rounded-lg px-5 py-2.5 text-xs font-semibold whitespace-nowrap"
              style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
            >
              {copiedInvite ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedInvite ? 'Copied invite link' : 'Copy invite link'}
            </button>
          </section>
        ) : (
          <section className="mt-8 grid gap-6 md:grid-cols-3">
            {ordered.map((person) => {
              const aiMatch = matchMap.get(person.id);
              const isConnected = connectedIds.includes(person.id);
              return (
                <article
                  key={person.id}
                  className="flex flex-col overflow-hidden rounded-xl"
                  style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)' }}
                >
                  <div className="relative aspect-square w-full overflow-hidden" style={{ background: 'var(--kith-bg)' }}>
                    {person.avatarUrl ? (
                      <img
                        src={person.avatarUrl}
                        alt={`Portrait of ${person.displayName}`}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center font-display text-3xl font-semibold" style={{ color: 'var(--kith-text-muted)' }}>
                        {person.displayName.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/80 via-black/30 to-transparent" />
                    <div className="absolute bottom-3 left-4 right-4 flex items-end justify-between text-white">
                      <div>
                        <h2 className="font-display text-base font-semibold leading-tight">{person.displayName}</h2>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-white/75">
                          <span>@{person.handle}</span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">{person.lookingFor}</span>
                        </div>
                      </div>
                      {person.zkVerified && (
                        <span className="flex items-center gap-1 text-[11px] text-emerald-300" title="Zero-knowledge proof verified">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Verified
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-1 flex-col p-5">
                    <p className="text-sm leading-relaxed" style={{ color: 'var(--kith-text-secondary)' }}>
                      {person.bio || 'New Kith member—say hello in Hearth.'}
                    </p>
                    {person.interests.length > 0 && (
                      <div className="mt-3 text-xs" style={{ color: 'var(--kith-text-muted)' }}>
                        {person.interests.join(' · ')}
                      </div>
                    )}

                    {aiMatch && (
                      <div
                        className="mt-4 border-t pt-4 text-xs leading-relaxed"
                        style={{ borderColor: 'var(--kith-border-subtle)' }}
                      >
                        <div className="flex items-center justify-between font-medium" style={{ color: 'var(--kith-accent)' }}>
                          <span>{aiMatch.sharedGround}</span>
                          <span className="font-mono">{aiMatch.compatibility}% fit</span>
                        </div>
                        <p className="mt-1.5" style={{ color: 'var(--kith-text-secondary)' }}>
                          {aiMatch.reason}
                        </p>
                        <p className="mt-2 italic" style={{ color: 'var(--kith-text-muted)' }}>
                          “{aiMatch.icebreaker}”
                        </p>
                      </div>
                    )}

                    <div className="mt-auto flex items-center gap-2 pt-5">
                      <button
                        type="button"
                        onClick={() => void onConnect(person, aiMatch?.icebreaker)}
                        disabled={isConnected}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap transition-opacity disabled:opacity-60"
                        style={{
                          background: isConnected ? 'var(--kith-surface-elevated)' : 'var(--kith-accent)',
                          color: isConnected ? 'var(--kith-accent)' : 'var(--kith-accent-ink)',
                        }}
                      >
                        {isConnected ? <Check className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
                        {isConnected ? 'Friends' : 'Add friend'}
                      </button>
                      {aiMatch && (
                        <button
                          type="button"
                          onClick={() => void onMessageIcebreaker(person.displayName, aiMatch.icebreaker)}
                          className="flex items-center justify-center rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap"
                          style={{ background: 'var(--kith-surface-elevated)', color: 'var(--kith-text)' }}
                          title="Send suggested icebreaker to Hearth room"
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </div>
    </div>
  );
};

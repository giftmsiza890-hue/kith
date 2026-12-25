import React, { useState } from 'react';
import { Sparkles, Trophy } from 'lucide-react';
import { PokerCard, PokerViewState, TriviaViewState } from '../lib/types';

interface GamesViewProps {
  poker: PokerViewState | null;
  trivia: TriviaViewState | null;
  clientId: string;
  currentUserName: string;
  onGameEvent: (payload: Record<string, unknown>) => void;
}

const SUIT_SYMBOL: Record<PokerCard['suit'], string> = {
  S: '♠',
  H: '♥',
  D: '♦',
  C: '♣',
};

const CardFace: React.FC<{ card: PokerCard }> = ({ card }) => {
  const hidden = card.rank === 0;
  const red = card.suit === 'H' || card.suit === 'D';
  return (
    <div
      className="flex h-20 w-14 flex-col items-center justify-center rounded-lg font-mono text-sm font-semibold select-none"
      style={{
        background: hidden ? 'var(--kith-surface-elevated)' : '#f8f9fa',
        color: hidden ? 'var(--kith-text-muted)' : red ? '#c93c3c' : '#12151a',
        border: '1px solid var(--kith-border)',
      }}
    >
      {hidden ? (
        <span>◆</span>
      ) : (
        <>
          <span>{card.label}</span>
          <span className="text-base leading-none">{SUIT_SYMBOL[card.suit]}</span>
        </>
      )}
    </div>
  );
};

export const GamesView: React.FC<GamesViewProps> = ({
  poker,
  trivia,
  clientId,
  currentUserName,
  onGameEvent,
}) => {
  const [tab, setTab] = useState<'poker' | 'trivia'>('poker');
  const [topicInput, setTopicInput] = useState('');
  const [generating, setGenerating] = useState(false);
  const [triviaError, setTriviaError] = useState<string | null>(null);

  const mySeatIndex = poker?.players.findIndex((p) => p.clientId === clientId) ?? -1;
  const isSeated = mySeatIndex >= 0;
  const isMyTurn = poker && isSeated && poker.activePlayerIndex === mySeatIndex && poker.phase !== 'waiting' && poker.phase !== 'showdown';

  const generateTriviaPack = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topicInput.trim()) return;
    setGenerating(true);
    setTriviaError(null);
    try {
      const resp = await fetch('/api/trivia/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: topicInput.trim(), count: 5 }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not generate trivia pack.');
      onGameEvent({ type: 'trivia:loadPack', topic: data.topic || topicInput.trim(), questions: data.questions });
      setTopicInput('');
    } catch (err) {
      setTriviaError(err instanceof Error ? err.message : 'Trivia pack generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-8 md:px-10">
      <div className="mx-auto max-w-5xl">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-6" style={{ borderColor: 'var(--kith-border)' }}>
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight">Game Lounge</h1>
            <p className="mt-1.5 text-sm" style={{ color: 'var(--kith-text-secondary)' }}>
              Real-time server-synced friendly rounds built to help new friends laugh and break the ice.
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-lg p-1" style={{ background: 'var(--kith-surface)' }}>
            <button
              type="button"
              onClick={() => setTab('poker')}
              className="rounded-md px-4 py-1.5 text-xs font-medium whitespace-nowrap transition-colors"
              style={{
                background: tab === 'poker' ? 'var(--kith-surface-elevated)' : 'transparent',
                color: tab === 'poker' ? 'var(--kith-text)' : 'var(--kith-text-muted)',
              }}
            >
              Texas Hold’em
            </button>
            <button
              type="button"
              onClick={() => setTab('trivia')}
              className="rounded-md px-4 py-1.5 text-xs font-medium whitespace-nowrap transition-colors"
              style={{
                background: tab === 'trivia' ? 'var(--kith-surface-elevated)' : 'transparent',
                color: tab === 'trivia' ? 'var(--kith-text)' : 'var(--kith-text-muted)',
              }}
            >
              Trivia Night
            </button>
          </div>
        </header>

        {tab === 'poker' ? (
          <section
            className="mt-7 rounded-xl p-6"
            style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-5" style={{ borderColor: 'var(--kith-border-subtle)' }}>
              <div>
                <div className="font-display text-base font-semibold capitalize">
                  {poker?.phase || 'waiting'} · Hand #{poker?.handNumber || 0}
                </div>
                <p className="mt-1 text-xs" style={{ color: 'var(--kith-text-secondary)' }}>
                  {poker?.lastAction || 'Join the table to start a friendly hand.'}
                </p>
              </div>
              <div className="flex items-center gap-6 font-mono text-sm">
                <div>
                  <span className="text-[11px]" style={{ color: 'var(--kith-text-muted)' }}>Pot </span>
                  <span style={{ color: 'var(--kith-accent)' }}>{poker?.pot ?? 0}</span>
                </div>
                <div>
                  <span className="text-[11px]" style={{ color: 'var(--kith-text-muted)' }}>Current bet </span>
                  <span>{poker?.currentBet ?? 0}</span>
                </div>
              </div>
            </div>

            {/* Community cards */}
            <div className="my-7 flex flex-col items-center justify-center">
              <div className="mb-3 text-xs" style={{ color: 'var(--kith-text-muted)' }}>
                Community cards
              </div>
              <div className="flex min-h-[84px] flex-wrap items-center justify-center gap-2.5">
                {poker && poker.community.length > 0 ? (
                  poker.community.map((card, i) => <CardFace key={`${card.suit}-${card.rank}-${i}`} card={card} />)
                ) : (
                  <p className="text-xs" style={{ color: 'var(--kith-text-muted)' }}>
                    Cards appear after the preflop round.
                  </p>
                )}
              </div>
              {poker?.winnerSummary && (
                <div className="mt-4 text-sm font-medium" style={{ color: 'var(--kith-accent)' }}>
                  {poker.winnerSummary}
                </div>
              )}
            </div>

            {/* Seated players */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {poker?.players.map((p, idx) => {
                const activeTurn = idx === poker.activePlayerIndex && poker.phase !== 'waiting' && poker.phase !== 'showdown';
                return (
                  <div
                    key={p.clientId}
                    className="rounded-lg p-4"
                    style={{
                      background: 'var(--kith-bg)',
                      border: activeTurn ? '1px solid var(--kith-accent)' : '1px solid var(--kith-border)',
                      opacity: p.folded ? 0.5 : 1,
                    }}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold">
                        {p.name} {p.clientId === clientId ? '(You)' : ''}
                      </span>
                      <span className="font-mono" style={{ color: 'var(--kith-accent)' }}>
                        {p.chips} chips
                      </span>
                    </div>
                    <div className="mt-1 text-[11px]" style={{ color: 'var(--kith-text-muted)' }}>
                      Bet {p.bet} · {p.folded ? 'Folded' : activeTurn ? 'Your move' : 'In hand'}
                    </div>
                    <div className="mt-3 flex gap-2">
                      {p.cards.map((c, ci) => (
                        <CardFace key={`${p.clientId}-${ci}`} card={c} />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Controls */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t pt-5" style={{ borderColor: 'var(--kith-border-subtle)' }}>
              <div className="flex items-center gap-2">
                {!isSeated && (
                  <button
                    type="button"
                    onClick={() => onGameEvent({ type: 'poker:join', displayName: currentUserName })}
                    className="rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap"
                    style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
                  >
                    Take a seat
                  </button>
                )}
                {isSeated && (poker?.phase === 'waiting' || poker?.phase === 'showdown') && (
                  <button
                    type="button"
                    onClick={() => onGameEvent({ type: 'poker:start' })}
                    className="rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap"
                    style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
                  >
                    Deal next hand
                  </button>
                )}
              </div>

              {isMyTurn && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onGameEvent({ type: 'poker:action', action: 'fold' })}
                    className="rounded-lg px-3.5 py-2 text-xs font-medium"
                    style={{ background: 'var(--kith-surface-elevated)', color: 'var(--kith-danger)' }}
                  >
                    Fold
                  </button>
                  <button
                    type="button"
                    onClick={() => onGameEvent({ type: 'poker:action', action: 'check' })}
                    className="rounded-lg px-3.5 py-2 text-xs font-medium"
                    style={{ background: 'var(--kith-surface-elevated)', color: 'var(--kith-text)' }}
                  >
                    Check / Call
                  </button>
                  <button
                    type="button"
                    onClick={() => onGameEvent({ type: 'poker:action', action: 'raise', amount: 40 })}
                    className="rounded-lg px-4 py-2 text-xs font-semibold"
                    style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
                  >
                    Raise 40
                  </button>
                </div>
              )}
            </div>
          </section>
        ) : (
          <section className="mt-7 grid gap-6 lg:grid-cols-3">
            <div
              className="rounded-xl p-6 lg:col-span-2"
              style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-4" style={{ borderColor: 'var(--kith-border-subtle)' }}>
                <div>
                  <div className="font-display text-base font-semibold">{trivia?.topic || 'General Curiosity'}</div>
                  <div className="text-xs" style={{ color: 'var(--kith-text-muted)' }}>
                    Question {(trivia?.questionIndex ?? 0) + 1} of {trivia?.totalQuestions ?? 5}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onGameEvent({ type: 'trivia:join', displayName: currentUserName })}
                    className="rounded-lg px-3 py-1.5 text-xs font-medium"
                    style={{ background: 'var(--kith-surface-elevated)', color: 'var(--kith-text)' }}
                  >
                    Join board
                  </button>
                  <button
                    type="button"
                    onClick={() => onGameEvent({ type: 'trivia:start' })}
                    className="rounded-lg px-3.5 py-1.5 text-xs font-semibold"
                    style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
                  >
                    {trivia?.status === 'lobby' || trivia?.status === 'finished' ? 'Start game' : 'Restart'}
                  </button>
                </div>
              </div>

              {trivia?.status === 'lobby' && (
                <div className="py-12 text-center">
                  <p className="font-display text-base font-semibold">Ready for trivia night?</p>
                  <p className="mt-1 text-xs" style={{ color: 'var(--kith-text-muted)' }}>
                    Start the default pack or generate a fresh round on any topic below.
                  </p>
                </div>
              )}

              {trivia && (trivia.status === 'question' || trivia.status === 'reveal') && trivia.currentQuestion && (
                <div className="mt-6">
                  <h2 className="font-display text-lg font-semibold leading-snug">
                    {trivia.currentQuestion.question}
                  </h2>
                  <div className="mt-5 grid gap-3 sm:grid-cols-2">
                    {trivia.currentQuestion.options.map((option, idx) => {
                      const revealed = trivia.status === 'reveal';
                      const correct = revealed && trivia.currentQuestion?.correctIndex === idx;
                      return (
                        <button
                          key={option}
                          type="button"
                          disabled={revealed}
                          onClick={() => onGameEvent({ type: 'trivia:answer', choice: idx })}
                          className="rounded-lg px-4 py-3 text-left text-sm transition-colors disabled:cursor-default"
                          style={{
                            background: correct ? 'var(--kith-accent-soft)' : 'var(--kith-bg)',
                            border: correct ? '1px solid var(--kith-accent)' : '1px solid var(--kith-border)',
                            color: correct ? 'var(--kith-accent)' : 'var(--kith-text)',
                          }}
                        >
                          {option}
                        </button>
                      );
                    })}
                  </div>
                  {trivia.status === 'reveal' && (
                    <div className="mt-5 flex justify-end">
                      <button
                        type="button"
                        onClick={() => onGameEvent({ type: 'trivia:next' })}
                        className="rounded-lg px-4 py-2 text-xs font-semibold"
                        style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
                      >
                        Next question
                      </button>
                    </div>
                  )}
                </div>
              )}

              {trivia?.status === 'finished' && (
                <div className="py-10 text-center">
                  <Trophy className="mx-auto mb-2 h-6 w-6" style={{ color: 'var(--kith-accent)' }} />
                  <p className="font-display text-lg font-semibold">Round complete</p>
                  <p className="mt-1 text-xs" style={{ color: 'var(--kith-text-muted)' }}>
                    Check the live scoreboard or generate a new topic pack.
                  </p>
                </div>
              )}

              <form onSubmit={generateTriviaPack} className="mt-6 flex flex-wrap gap-2 border-t pt-5" style={{ borderColor: 'var(--kith-border-subtle)' }}>
                <input
                  value={topicInput}
                  onChange={(e) => setTopicInput(e.target.value)}
                  placeholder="Generate custom pack (e.g. 90s Cinema, Astronomy, World Food)"
                  className="min-w-[200px] flex-1 rounded-lg px-3.5 py-2 text-xs outline-none"
                  style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
                />
                <button
                  type="submit"
                  disabled={generating || !topicInput.trim()}
                  className="flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                  style={{ background: 'var(--kith-surface-elevated)', color: 'var(--kith-text)' }}
                >
                  <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--kith-accent)' }} />
                  {generating ? 'Generating…' : 'Create pack'}
                </button>
              </form>
              {triviaError && (
                <p className="mt-2 text-xs" style={{ color: 'var(--kith-warn)' }}>
                  {triviaError}
                </p>
              )}
            </div>

            <aside
              className="rounded-xl p-6"
              style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)' }}
            >
              <h3 className="font-display text-sm font-semibold">Scoreboard</h3>
              <div className="mt-4 flex flex-col gap-3">
                {trivia && trivia.scores.length > 0 ? (
                  trivia.scores.map((entry, idx) => (
                    <div
                      key={entry.userId}
                      className="flex items-center justify-between border-b pb-2.5 text-sm last:border-none"
                      style={{ borderColor: 'var(--kith-border-subtle)' }}
                    >
                      <span>
                        <span className="mr-2 font-mono text-xs" style={{ color: 'var(--kith-text-muted)' }}>
                          {idx + 1}.
                        </span>
                        {entry.name}
                      </span>
                      <span className="font-mono font-semibold" style={{ color: 'var(--kith-accent)' }}>
                        {entry.score}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-xs" style={{ color: 'var(--kith-text-muted)' }}>
                    Players appear here once they join the round.
                  </p>
                )}
              </div>
            </aside>
          </section>
        )}
      </div>
    </div>
  );
};

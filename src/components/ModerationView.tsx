import React, { useState } from 'react';
import { Shield } from 'lucide-react';
import { ModerationEntry, Room } from '../lib/types';

interface ModerationViewProps {
  rooms: Room[];
  onUpdateRoomPolicy: (roomId: string, patch: Partial<Pick<Room, 'disappearSeconds' | 'slowModeSeconds' | 'kindnessFilter'>>) => void;
  logs: ModerationEntry[];
  onLogAction: (roomId: string, action: ModerationEntry['action'], targetName: string, reason: string) => Promise<void>;
}

export const ModerationView: React.FC<ModerationViewProps> = ({
  rooms,
  onUpdateRoomPolicy,
  logs,
  onLogAction,
}) => {
  const [targetRoom, setTargetRoom] = useState(rooms[0]?.id || 'hearth');
  const [targetName, setTargetName] = useState('');
  const [action, setAction] = useState<ModerationEntry['action']>('report');
  const [reason, setReason] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetName.trim()) return;
    await onLogAction(targetRoom, action, targetName.trim(), reason.trim() || 'Community safety check.');
    setTargetName('');
    setReason('');
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-8 md:px-10">
      <div className="mx-auto max-w-5xl">
        <header className="border-b pb-6" style={{ borderColor: 'var(--kith-border)' }}>
          <h1 className="font-display text-2xl font-semibold tracking-tight">Group Moderation</h1>
          <p className="mt-1.5 text-sm" style={{ color: 'var(--kith-text-secondary)' }}>
            Lightweight tools to keep every room warm, respectful, and welcoming for new friends.
          </p>
        </header>

        {/* Room policies */}
        <section className="mt-7 overflow-x-auto rounded-xl" style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)' }}>
          <table className="w-full min-w-[580px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b text-xs" style={{ borderColor: 'var(--kith-border)', color: 'var(--kith-text-muted)' }}>
                <th className="px-5 py-3 font-medium">Room</th>
                <th className="px-5 py-3 font-medium">Kindness filter</th>
                <th className="px-5 py-3 font-medium">Slow mode</th>
                <th className="px-5 py-3 font-medium">Disappearing timer</th>
              </tr>
            </thead>
            <tbody>
              {rooms.map((r) => (
                <tr key={r.id} className="border-b text-xs last:border-none" style={{ borderColor: 'var(--kith-border-subtle)' }}>
                  <td className="px-5 py-3.5 font-medium">{r.name}</td>
                  <td className="px-5 py-3.5">
                    <button
                      type="button"
                      onClick={() => onUpdateRoomPolicy(r.id, { kindnessFilter: !r.kindnessFilter })}
                      className="rounded-md px-3 py-1 font-medium"
                      style={{
                        background: r.kindnessFilter ? 'var(--kith-accent-soft)' : 'var(--kith-bg)',
                        color: r.kindnessFilter ? 'var(--kith-accent)' : 'var(--kith-text-muted)',
                      }}
                    >
                      {r.kindnessFilter ? 'Enabled' : 'Off'}
                    </button>
                  </td>
                  <td className="px-5 py-3.5">
                    <button
                      type="button"
                      onClick={() => onUpdateRoomPolicy(r.id, { slowModeSeconds: r.slowModeSeconds === 0 ? 5 : 0 })}
                      className="rounded-md px-3 py-1 font-mono"
                      style={{
                        background: r.slowModeSeconds > 0 ? 'var(--kith-accent-soft)' : 'var(--kith-bg)',
                        color: r.slowModeSeconds > 0 ? 'var(--kith-accent)' : 'var(--kith-text-muted)',
                      }}
                    >
                      {r.slowModeSeconds > 0 ? `${r.slowModeSeconds}s` : 'Off'}
                    </button>
                  </td>
                  <td className="px-5 py-3.5">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateRoomPolicy(r.id, {
                          disappearSeconds: r.disappearSeconds === 0 ? 3600 : r.disappearSeconds === 3600 ? 60 : 0,
                        })
                      }
                      className="rounded-md px-3 py-1 font-mono"
                      style={{ background: 'var(--kith-bg)', color: 'var(--kith-text-secondary)' }}
                    >
                      {r.disappearSeconds === 0 ? 'Off' : r.disappearSeconds < 120 ? `${r.disappearSeconds}s` : `${Math.round(r.disappearSeconds / 60)}m`}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* Log action */}
        <form
          onSubmit={handleSubmit}
          className="mt-7 rounded-xl p-6"
          style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)' }}
        >
          <div className="flex items-center gap-2 font-display text-base font-semibold">
            <Shield className="h-4 w-4" style={{ color: 'var(--kith-accent)' }} />
            Record moderation action
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-4">
            <select
              value={targetRoom}
              onChange={(e) => setTargetRoom(e.target.value)}
              className="rounded-lg px-3 py-2 text-xs outline-none"
              style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
            <select
              value={action}
              onChange={(e) => setAction(e.target.value as ModerationEntry['action'])}
              className="rounded-lg px-3 py-2 text-xs outline-none"
              style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
            >
              <option value="report">Report</option>
              <option value="mute">Mute</option>
              <option value="kick">Kick</option>
              <option value="delete">Remove message</option>
            </select>
            <input
              value={targetName}
              onChange={(e) => setTargetName(e.target.value)}
              placeholder="Member name"
              className="rounded-lg px-3 py-2 text-xs outline-none"
              style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
            />
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Short reason"
              className="rounded-lg px-3 py-2 text-xs outline-none"
              style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
            />
          </div>
          <button
            type="submit"
            disabled={!targetName.trim()}
            className="mt-4 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap disabled:opacity-40"
            style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
          >
            Save log entry
          </button>
        </form>

        {/* Log history */}
        <section className="mt-7 rounded-xl p-6" style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)' }}>
          <h2 className="font-display text-sm font-semibold">Recent safety log</h2>
          <div className="mt-4 flex flex-col gap-3">
            {logs.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--kith-text-muted)' }}>
                Everything is calm. Moderation actions and reports will appear here.
              </p>
            ) : (
              logs.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 text-xs last:border-none"
                  style={{ borderColor: 'var(--kith-border-subtle)' }}
                >
                  <div>
                    <span className="font-medium capitalize">{item.action}</span>
                    <span style={{ color: 'var(--kith-text-muted)' }}> · {item.targetName} · {item.reason}</span>
                  </div>
                  <span className="font-mono text-[11px]" style={{ color: 'var(--kith-text-muted)' }}>
                    {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};

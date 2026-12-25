import React, { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'primary' | 'subtle' | 'sidebar';
  label?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'subtle',
  label = 'Download app',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  const buttonClass =
    variant === 'primary'
      ? 'flex items-center gap-2 rounded-lg px-5 py-3 text-sm font-semibold whitespace-nowrap transition-opacity hover:opacity-90'
      : variant === 'sidebar'
        ? 'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium whitespace-nowrap transition-colors'
        : 'flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-medium whitespace-nowrap transition-colors';

  const buttonStyle: React.CSSProperties =
    variant === 'primary'
      ? { background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }
      : { background: 'var(--kith-surface-elevated)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' };

  return (
    <>
      <button type="button" onClick={() => void handleClick()} className={buttonClass} style={buttonStyle}>
        <Download className="h-3.5 w-3.5 shrink-0" style={{ color: variant === 'primary' ? 'var(--kith-accent-ink)' : 'var(--kith-accent)' }} />
        <span>{label}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="kith-install-title"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-xl p-6 shadow-2xl"
            style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <h3 id="kith-install-title" className="font-display text-base font-semibold">
                Install Kith on this device
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="rounded p-1"
                style={{ color: 'var(--kith-text-muted)' }}
                aria-label="Close install instructions"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {isIOS ? (
              <p className="mt-3 text-sm leading-relaxed" style={{ color: 'var(--kith-text-secondary)' }}>
                1. Tap the <strong>Share</strong> icon in Safari.<br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.<br />
                3. Tap <strong>Add</strong> to launch Kith full-screen.
              </p>
            ) : (
              <p className="mt-3 text-sm leading-relaxed" style={{ color: 'var(--kith-text-secondary)' }}>
                Open Kith in its own browser tab (Chrome, Edge, Brave, or Safari), then click the <strong>Install</strong> icon in the address bar or browser menu to add it to your desktop or home screen.
              </p>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full rounded-lg px-4 py-2.5 text-xs font-semibold"
              style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};

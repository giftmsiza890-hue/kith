import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="flex min-h-screen items-center justify-center p-6"
          style={{ background: 'var(--kith-bg)', color: 'var(--kith-text)' }}
        >
          <div
            className="w-full max-w-md rounded-xl p-6"
            style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)' }}
          >
            <h2 className="font-display text-lg font-semibold">Something interrupted Kith</h2>
            <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--kith-text-secondary)' }}>
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="mt-5 rounded-lg px-4 py-2 text-sm font-medium whitespace-nowrap transition-opacity hover:opacity-90"
              style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
            >
              Try again
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

import React, { useEffect, useState } from 'react';
import { ArrowUpRight, Building2, Check, Copy, CreditCard, ExternalLink, Wallet } from 'lucide-react';
import { LedgerEntry, PayoutRequest } from '../lib/types';

interface WalletViewProps {
  userEmail: string;
  walletAddress: string;
  balanceUsdc: number;
  totalMbTransferred: number;
  earningsUsd: number;
  ratePerMbUsd: number;
  ledger: LedgerEntry[];
  payouts: PayoutRequest[];
  payoutMethod: PayoutRequest['method'];
  payoutAccountLabel: string;
  payoutThresholdUsd: number;
  onSavePayoutSettings: (
    method: PayoutRequest['method'],
    accountLabel: string,
    thresholdUsd: number,
  ) => Promise<void>;
  onRequestPayout: (amountUsd: number, method: PayoutRequest['method'], destinationLabel: string) => Promise<void>;
  onQuickTipSelfDemo: () => Promise<void>;
  onConnectExternalWallet: () => Promise<void>;
}

const METHOD_LABELS: Record<PayoutRequest['method'], string> = {
  bank_ach: 'Bank Transfer (ACH / SEPA)',
  instant_debit: 'Instant Debit Card',
  mobile_money: 'Mobile Money (M-Pesa / MTN)',
  usdc_offramp: 'USDC Off-Ramp',
};

export const WalletView: React.FC<WalletViewProps> = ({
  userEmail,
  walletAddress,
  balanceUsdc,
  totalMbTransferred,
  earningsUsd,
  ratePerMbUsd,
  ledger,
  payouts,
  payoutMethod,
  payoutAccountLabel,
  payoutThresholdUsd,
  onSavePayoutSettings,
  onRequestPayout,
  onConnectExternalWallet,
}) => {
  const [copied, setCopied] = useState(false);
  const [method, setMethod] = useState<PayoutRequest['method']>(payoutMethod);
  const [accountLabel, setAccountLabel] = useState(payoutAccountLabel || '');
  const [threshold, setThreshold] = useState(payoutThresholdUsd || 10);
  const [withdrawAmount, setWithdrawAmount] = useState('10.00');
  const [savedFlag, setSavedFlag] = useState(false);
  const [payoutNotice, setPayoutNotice] = useState<string | null>(null);

  // Live payment provider state (Paystack / Stripe — $0 monthly fee to connect)
  const [paymentStatus, setPaymentStatus] = useState<{
    paystackReady: boolean;
    stripeReady: boolean;
    activeProvider: 'paystack' | 'stripe' | null;
    defaultCurrency: string;
  } | null>(null);
  const [selectedProvider, setSelectedProvider] = useState<'paystack' | 'stripe'>('paystack');
  const [topUpAmount, setTopUpAmount] = useState('10');
  const [topUpCurrency, setTopUpCurrency] = useState('USD');
  const [receiptEmail, setReceiptEmail] = useState(userEmail || '');
  const [creatingCheckout, setCreatingCheckout] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);

  useEffect(() => {
    if (userEmail && !receiptEmail) setReceiptEmail(userEmail);
  }, [userEmail, receiptEmail]);

  useEffect(() => {
    fetch('/api/payments/status')
      .then((r) => r.json())
      .then((data) => {
        setPaymentStatus(data);
        if (data.activeProvider) setSelectedProvider(data.activeProvider);
        if (data.defaultCurrency) setTopUpCurrency(data.defaultCurrency);
      })
      .catch(() => undefined);
  }, []);

  const isSafeCheckoutUrl = (urlStr: string): boolean => {
    try {
      const parsed = new URL(urlStr);
      return (
        parsed.protocol === 'https:' &&
        (parsed.hostname === 'checkout.paystack.com' ||
          parsed.hostname === 'checkout.stripe.com' ||
          parsed.hostname.endsWith('.paystack.com') ||
          parsed.hostname.endsWith('.stripe.com'))
      );
    } catch {
      return false;
    }
  };

  const handleCreateCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckoutError(null);
    setCheckoutUrl(null);
    setCreatingCheckout(true);
    try {
      const resp = await fetch('/api/payments/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: selectedProvider,
          amount: Number(topUpAmount),
          currency: topUpCurrency,
          email: receiptEmail.trim(),
          description: 'Kith Wallet Balance & Creator Tipping Credit',
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not start checkout.');
      if (data.checkoutUrl && isSafeCheckoutUrl(data.checkoutUrl)) {
        setCheckoutUrl(data.checkoutUrl);
      } else {
        throw new Error('Payment provider returned an unexpected checkout URL.');
      }
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Unable to start live payment.');
    } finally {
      setCreatingCheckout(false);
    }
  };

  // Interactive broke-founder unit economics calculator
  const [dailyUsers, setDailyUsers] = useState(500);
  const [mbPerUser, setMbPerUser] = useState(45);
  const [customRate, setCustomRate] = useState(ratePerMbUsd);
  const monthlyMb = dailyUsers * mbPerUser * 30;
  const estMonthlyGross = monthlyMb * customRate;
  const tipFeeBoost = dailyUsers * 0.12 * 0.05 * 30; // 12% users tip, $0.05 avg platform cut

  const copyAddr = () => {
    void navigator.clipboard.writeText(walletAddress);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSavePayoutSettings(method, accountLabel.trim() || 'Primary Bank ···· 4821', Number(threshold) || 10);
    setSavedFlag(true);
    window.setTimeout(() => setSavedFlag(false), 2000);
  };

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    setPayoutNotice(null);
    const amt = Number(withdrawAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setPayoutNotice('Enter a valid amount greater than zero.');
      return;
    }
    const available = earningsUsd + balanceUsdc;
    if (amt > available) {
      setPayoutNotice(`Available balance is $${available.toFixed(2)}. Earn more from tips or metered traffic before withdrawing.`);
      return;
    }
    await onRequestPayout(amt, method, accountLabel.trim() || METHOD_LABELS[method]);
    setPayoutNotice('Payout request recorded in your ledger as pending.');
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-8 md:px-10">
      <div className="mx-auto max-w-5xl">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-6" style={{ borderColor: 'var(--kith-border)' }}>
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight">Wallet & Payouts</h1>
            <p className="mt-1.5 max-w-2xl text-sm" style={{ color: 'var(--kith-text-secondary)' }}>
              Built-in tipping wallet, real-time MB-to-cash usage metering, and bank payout configuration built for launching on a $0 budget.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onConnectExternalWallet()}
            className="flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium whitespace-nowrap"
            style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
          >
            <Wallet className="h-3.5 w-3.5" style={{ color: 'var(--kith-accent)' }} />
            Connect browser wallet
          </button>
        </header>

        {/* Clean 4-column metric row */}
        <section
          className="mt-7 grid gap-px overflow-hidden rounded-xl sm:grid-cols-2 lg:grid-cols-4"
          style={{ background: 'var(--kith-border)', border: '1px solid var(--kith-border)' }}
        >
          <div className="p-5" style={{ background: 'var(--kith-surface)' }}>
            <div className="text-xs" style={{ color: 'var(--kith-text-muted)' }}>Metered traffic</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold">{totalMbTransferred.toFixed(3)} MB</div>
            <div className="mt-1 text-[11px]" style={{ color: 'var(--kith-text-muted)' }}>Messages, files & signaling</div>
          </div>
          <div className="p-5" style={{ background: 'var(--kith-surface)' }}>
            <div className="text-xs" style={{ color: 'var(--kith-text-muted)' }}>Accrued MB revenue</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold" style={{ color: 'var(--kith-accent)' }}>
              ${earningsUsd.toFixed(4)}
            </div>
            <div className="mt-1 text-[11px]" style={{ color: 'var(--kith-text-muted)' }}>@ ${customRate.toFixed(4)} per MB</div>
          </div>
          <div className="p-5" style={{ background: 'var(--kith-surface)' }}>
            <div className="text-xs" style={{ color: 'var(--kith-text-muted)' }}>Tipping balance (USDC)</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold">${balanceUsdc.toFixed(2)}</div>
            <div className="mt-1 text-[11px]" style={{ color: 'var(--kith-text-muted)' }}>In-app peer tips</div>
          </div>
          <div className="p-5" style={{ background: 'var(--kith-surface)' }}>
            <div className="text-xs" style={{ color: 'var(--kith-text-muted)' }}>Wallet address</div>
            <button
              type="button"
              onClick={copyAddr}
              className="mt-2 flex items-center gap-1.5 font-mono text-xs hover:underline"
              style={{ color: 'var(--kith-text)' }}
            >
              <span>{walletAddress.slice(0, 10)}…{walletAddress.slice(-6)}</span>
              {copied ? <Check className="h-3 w-3" style={{ color: 'var(--kith-accent)' }} /> : <Copy className="h-3 w-3" />}
            </button>
            <div className="mt-1.5 text-[11px]" style={{ color: 'var(--kith-text-muted)' }}>Derived locally</div>
          </div>
        </section>

        {/* Broke-founder MB-to-cash economics calculator */}
        <section
          className="mt-7 rounded-xl p-6"
          style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)' }}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold">MB-to-cash revenue model</h2>
              <p className="mt-1 text-xs" style={{ color: 'var(--kith-text-secondary)' }}>
                Model how usage, ad-supported bandwidth credits, and small tip fees turn daily activity into bankable revenue.
              </p>
            </div>
            <div className="text-right">
              <div className="font-mono text-2xl font-semibold" style={{ color: 'var(--kith-accent)' }}>
                ${(estMonthlyGross + tipFeeBoost).toLocaleString(undefined, { maximumFractionDigits: 0 })} / mo
              </div>
              <div className="font-mono text-[11px]" style={{ color: 'var(--kith-text-muted)' }}>
                {(monthlyMb / 1024).toFixed(1)} GB / mo metered
              </div>
            </div>
          </div>

          <div className="mt-5 grid gap-5 md:grid-cols-3">
            <label className="block text-xs">
              <span className="flex justify-between" style={{ color: 'var(--kith-text-secondary)' }}>
                <span>Daily active users</span>
                <span className="font-mono">{dailyUsers.toLocaleString()}</span>
              </span>
              <input
                type="range"
                min={50}
                max={10000}
                step={50}
                value={dailyUsers}
                onChange={(e) => setDailyUsers(Number(e.target.value))}
                className="mt-2 w-full accent-emerald-400"
              />
            </label>
            <label className="block text-xs">
              <span className="flex justify-between" style={{ color: 'var(--kith-text-secondary)' }}>
                <span>Avg MB per user / day</span>
                <span className="font-mono">{mbPerUser} MB</span>
              </span>
              <input
                type="range"
                min={5}
                max={300}
                step={5}
                value={mbPerUser}
                onChange={(e) => setMbPerUser(Number(e.target.value))}
                className="mt-2 w-full accent-emerald-400"
              />
            </label>
            <label className="block text-xs">
              <span className="flex justify-between" style={{ color: 'var(--kith-text-secondary)' }}>
                <span>Target rate per MB</span>
                <span className="font-mono">${customRate.toFixed(4)}</span>
              </span>
              <input
                type="range"
                min={0.0005}
                max={0.01}
                step={0.0005}
                value={customRate}
                onChange={(e) => setCustomRate(Number(e.target.value))}
                className="mt-2 w-full accent-emerald-400"
              />
            </label>
          </div>
          <p className="mt-4 text-[11px] leading-relaxed" style={{ color: 'var(--kith-text-muted)' }}>
            Production note: real bank payouts settle through your connected Paystack or Stripe merchant account once you add your free secret key in Settings &gt; Secrets.
          </p>
        </section>

        {/* Live Payment Provider Checkout (Paystack & Stripe — free to connect) */}
        <section
          className="mt-7 rounded-xl p-6"
          style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)' }}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 font-display text-base font-semibold">
                <CreditCard className="h-4 w-4" style={{ color: 'var(--kith-accent)' }} />
                Live payments (free to connect)
              </div>
              <p className="mt-1 max-w-xl text-xs leading-relaxed" style={{ color: 'var(--kith-text-secondary)' }}>
                Accept real cards, bank transfers, and mobile money via <strong>Paystack</strong> or <strong>Stripe</strong>—both have $0 monthly and $0 setup fees.
              </p>
            </div>
            <div className="text-xs font-mono" style={{ color: 'var(--kith-text-muted)' }}>
              {paymentStatus?.activeProvider ? (
                <span style={{ color: 'var(--kith-accent)' }}>
                  Connected: {paymentStatus.activeProvider === 'paystack' ? 'Paystack' : 'Stripe'}
                </span>
              ) : (
                <span>Ready for secret key</span>
              )}
            </div>
          </div>

          <form onSubmit={handleCreateCheckout} className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <select
              value={selectedProvider}
              onChange={(e) => setSelectedProvider(e.target.value as 'paystack' | 'stripe')}
              className="rounded-lg px-3 py-2 text-xs outline-none"
              style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
            >
              <option value="paystack">
                Paystack {paymentStatus?.paystackReady ? '(live)' : '(setup needed)'}
              </option>
              <option value="stripe">
                Stripe {paymentStatus?.stripeReady ? '(live)' : '(setup needed)'}
              </option>
            </select>
            <select
              value={topUpCurrency}
              onChange={(e) => setTopUpCurrency(e.target.value)}
              className="rounded-lg px-3 py-2 font-mono text-xs outline-none"
              style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
            >
              {['USD', 'ZAR', 'NGN', 'GHS', 'KES', 'EUR', 'GBP'].map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <input
              type="number"
              min={0.5}
              step={0.5}
              value={topUpAmount}
              onChange={(e) => setTopUpAmount(e.target.value)}
              placeholder="Amount"
              className="rounded-lg px-3 py-2 font-mono text-xs outline-none"
              style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
            />
            <input
              type="email"
              required
              value={receiptEmail}
              onChange={(e) => setReceiptEmail(e.target.value)}
              placeholder="Receipt email"
              className="rounded-lg px-3 py-2 text-xs outline-none"
              style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
            />
            <button
              type="submit"
              disabled={creatingCheckout}
              className="rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
              style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
            >
              {creatingCheckout ? 'Starting…' : 'Start live checkout'}
            </button>
          </form>

          {checkoutError && (
            <p className="mt-3 text-xs leading-relaxed" style={{ color: 'var(--kith-warn)' }}>
              {checkoutError}
            </p>
          )}

          {checkoutUrl && (
            <div
              className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3 text-xs"
              style={{ background: 'var(--kith-accent-soft)', border: '1px solid var(--kith-accent)' }}
            >
              <span>Your secure checkout session is ready on {selectedProvider === 'paystack' ? 'Paystack' : 'Stripe'}.</span>
              <a
                href={checkoutUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-semibold hover:underline"
                style={{ color: 'var(--kith-accent)' }}
              >
                Open secure checkout
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          )}

          {!paymentStatus?.activeProvider && (
            <p className="mt-4 text-[11px] leading-relaxed" style={{ color: 'var(--kith-text-muted)' }}>
              To go live for free: create a free account at Paystack or Stripe, copy your secret key, and save it in <strong>Settings &gt; Secrets</strong> as <span className="font-mono">PAYSTACK_SECRET_KEY</span> or <span className="font-mono">STRIPE_SECRET_KEY</span>. Keys stay strictly on the server.
            </p>
          )}
        </section>

        {/* Bank payout settings & withdrawal request */}
        <section className="mt-7 grid gap-6 lg:grid-cols-2">
          <form
            onSubmit={handleSaveSettings}
            className="rounded-xl p-6"
            style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)' }}
          >
            <div className="flex items-center gap-2 font-display text-base font-semibold">
              <Building2 className="h-4 w-4" style={{ color: 'var(--kith-accent)' }} />
              Fiat payout destination
            </div>
            <div className="mt-4 flex flex-col gap-3.5">
              <div>
                <label className="block text-xs" style={{ color: 'var(--kith-text-secondary)' }}>Payout rail</label>
                <select
                  value={method}
                  onChange={(e) => setMethod(e.target.value as PayoutRequest['method'])}
                  className="mt-1.5 w-full rounded-lg px-3 py-2 text-sm outline-none"
                  style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
                >
                  {Object.entries(METHOD_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>{label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs" style={{ color: 'var(--kith-text-secondary)' }}>
                  Account nickname & last 4 digits (never enter full routing/account numbers here)
                </label>
                <input
                  value={accountLabel}
                  onChange={(e) => setAccountLabel(e.target.value)}
                  placeholder="Checking ···· 4821"
                  className="mt-1.5 w-full rounded-lg px-3 py-2 text-sm outline-none"
                  style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
                />
              </div>
              <div>
                <label className="block text-xs" style={{ color: 'var(--kith-text-secondary)' }}>
                  Auto-payout threshold (USD)
                </label>
                <input
                  type="number"
                  min={5}
                  step={5}
                  value={threshold}
                  onChange={(e) => setThreshold(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-lg px-3 py-2 font-mono text-sm outline-none"
                  style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
                />
              </div>
              <button
                type="submit"
                className="mt-1 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap self-start"
                style={{ background: 'var(--kith-surface-elevated)', color: 'var(--kith-text)' }}
              >
                {savedFlag ? 'Destination saved' : 'Save payout settings'}
              </button>
            </div>
          </form>

          <form
            onSubmit={handleWithdraw}
            className="rounded-xl p-6"
            style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)' }}
          >
            <div className="flex items-center gap-2 font-display text-base font-semibold">
              <ArrowUpRight className="h-4 w-4" style={{ color: 'var(--kith-accent)' }} />
              Request withdrawal
            </div>
            <p className="mt-1.5 text-xs" style={{ color: 'var(--kith-text-secondary)' }}>
              Withdraw available USDC tips and accrued MB earnings to your selected destination.
            </p>
            <div className="mt-4">
              <label className="block text-xs" style={{ color: 'var(--kith-text-secondary)' }}>Amount (USD)</label>
              <input
                type="number"
                min={0.01}
                step={0.01}
                value={withdrawAmount}
                onChange={(e) => setWithdrawAmount(e.target.value)}
                className="mt-1.5 w-full rounded-lg px-3 py-2 font-mono text-sm outline-none"
                style={{ background: 'var(--kith-bg)', border: '1px solid var(--kith-border)', color: 'var(--kith-text)' }}
              />
            </div>
            <button
              type="submit"
              className="mt-4 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap"
              style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
            >
              Submit payout request
            </button>
            {payoutNotice && (
              <p className="mt-3 text-xs" style={{ color: 'var(--kith-warn)' }}>
                {payoutNotice}
              </p>
            )}

            {payouts.length > 0 && (
              <div className="mt-5 border-t pt-4" style={{ borderColor: 'var(--kith-border-subtle)' }}>
                <div className="text-xs font-medium" style={{ color: 'var(--kith-text-secondary)' }}>Recent payouts</div>
                <div className="mt-2 flex flex-col gap-2">
                  {payouts.slice(0, 4).map((p) => (
                    <div key={p.id} className="flex items-center justify-between text-xs">
                      <span className="truncate">{p.destinationLabel} · {p.status}</span>
                      <span className="font-mono">${p.amountUsd.toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </form>
        </section>

        {/* Ledger */}
        <section className="mt-7 overflow-x-auto rounded-xl" style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)' }}>
          <table className="w-full min-w-[560px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b text-xs" style={{ borderColor: 'var(--kith-border)', color: 'var(--kith-text-muted)' }}>
                <th className="px-5 py-3 font-medium">Event</th>
                <th className="px-5 py-3 font-medium">Kind</th>
                <th className="px-5 py-3 text-right font-medium">MB</th>
                <th className="px-5 py-3 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {ledger.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-8 text-center text-xs" style={{ color: 'var(--kith-text-muted)' }}>
                    Send a message, share a file, or tip a friend to start recording ledger activity.
                  </td>
                </tr>
              ) : (
                ledger.slice(0, 12).map((entry) => (
                  <tr key={entry.id} className="border-b text-xs last:border-none" style={{ borderColor: 'var(--kith-border-subtle)' }}>
                    <td className="px-5 py-3">{entry.description}</td>
                    <td className="px-5 py-3" style={{ color: 'var(--kith-text-muted)' }}>{entry.kind.replace('_', ' ')}</td>
                    <td className="px-5 py-3 text-right font-mono">{entry.mbDelta ? entry.mbDelta.toFixed(3) : '—'}</td>
                    <td
                      className="px-5 py-3 text-right font-mono font-medium"
                      style={{ color: entry.amountUsd >= 0 ? 'var(--kith-accent)' : 'var(--kith-text-secondary)' }}
                    >
                      {entry.amountUsd >= 0 ? '+' : ''}${entry.amountUsd.toFixed(4)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
};

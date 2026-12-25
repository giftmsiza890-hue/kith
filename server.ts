import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Shared server-side Gemini client (never exposed to browser)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const app = express();
app.use(
  express.json({
    limit: '4mb',
    verify: (req: express.Request & { rawBody?: Buffer }, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, uptime: process.uptime(), activeClients: wss.clients.size });
});

// --- Free-to-Connect Live Payment Providers (Paystack & Stripe) ---
const ALLOWED_CURRENCIES = new Set(['USD', 'ZAR', 'NGN', 'GHS', 'KES', 'EUR', 'GBP']);
const SAFE_REF_REGEX = /^[a-zA-Z0-9_\-]{6,120}$/;

function getBaseOrigin(req: express.Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/$/, '');
  }
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000').split(',')[0].trim();
  return `${proto}://${host}`;
}

app.get('/api/payments/status', (_req, res) => {
  const paystackReady = Boolean(process.env.PAYSTACK_SECRET_KEY?.trim());
  const stripeReady = Boolean(process.env.STRIPE_SECRET_KEY?.trim());
  const defaultCurrency = ALLOWED_CURRENCIES.has((process.env.DEFAULT_PAYMENT_CURRENCY || 'USD').toUpperCase())
    ? (process.env.DEFAULT_PAYMENT_CURRENCY || 'USD').toUpperCase()
    : 'USD';

  res.json({
    paystackReady,
    stripeReady,
    activeProvider: paystackReady ? 'paystack' : stripeReady ? 'stripe' : null,
    defaultCurrency,
  });
});

app.post('/api/payments/checkout', async (req, res) => {
  try {
    const requestedProvider = String(req.body?.provider || '').toLowerCase();
    const amount = Number(req.body?.amount);
    const currencyRaw = String(req.body?.currency || process.env.DEFAULT_PAYMENT_CURRENCY || 'USD').toUpperCase();
    const email = String(req.body?.email || '').trim().slice(0, 200);
    const description = String(req.body?.description || 'Kith Wallet Top-Up & Creator Tip Credit').slice(0, 140);

    if (!Number.isFinite(amount) || amount < 0.5 || amount > 10000) {
      return res.status(400).json({ error: 'Amount must be between 0.50 and 10,000.00.' });
    }
    if (!ALLOWED_CURRENCIES.has(currencyRaw)) {
      return res.status(400).json({ error: 'Unsupported currency selected.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'A valid email address is required for the payment receipt.' });
    }

    const paystackKey = process.env.PAYSTACK_SECRET_KEY?.trim();
    const stripeKey = process.env.STRIPE_SECRET_KEY?.trim();
    const provider =
      requestedProvider === 'paystack' && paystackKey
        ? 'paystack'
        : requestedProvider === 'stripe' && stripeKey
          ? 'stripe'
          : paystackKey
            ? 'paystack'
            : stripeKey
              ? 'stripe'
              : '';

    if (!provider) {
      return res.status(503).json({
        error:
          'No live payment key is connected yet. Add PAYSTACK_SECRET_KEY (free account at paystack.com) or STRIPE_SECRET_KEY (free account at stripe.com) in Settings > Secrets.',
      });
    }

    const origin = getBaseOrigin(req);
    const unitAmount = Math.round(amount * 100);

    if (provider === 'paystack') {
      const reference = `kith_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
      const paystackResp = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${paystackKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email,
          amount: unitAmount,
          currency: currencyRaw,
          reference,
          callback_url: `${origin}/?payment_provider=paystack&payment_ref=${encodeURIComponent(reference)}`,
          metadata: {
            source: 'kith_wallet',
            description,
          },
        }),
      });
      const data = (await paystackResp.json()) as {
        status?: boolean;
        message?: string;
        data?: { authorization_url?: string; reference?: string };
      };
      if (!paystackResp.ok || !data.status || !data.data?.authorization_url) {
        return res.status(502).json({ error: data.message || 'Paystack could not initialize checkout.' });
      }
      return res.json({
        provider: 'paystack',
        reference: data.data.reference || reference,
        checkoutUrl: data.data.authorization_url,
      });
    }

    // Stripe Checkout Session (via official REST API — zero extra SDK required)
    const params = new URLSearchParams();
    params.set('mode', 'payment');
    params.set('customer_email', email);
    params.set('success_url', `${origin}/?payment_provider=stripe&session_id={CHECKOUT_SESSION_ID}`);
    params.set('cancel_url', `${origin}/?payment_cancelled=1`);
    params.set('line_items[0][price_data][currency]', currencyRaw.toLowerCase());
    params.set('line_items[0][price_data][unit_amount]', String(unitAmount));
    params.set('line_items[0][price_data][product_data][name]', description);
    params.set('line_items[0][quantity]', '1');

    const stripeResp = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });
    const stripeData = (await stripeResp.json()) as {
      id?: string;
      url?: string;
      error?: { message?: string };
    };
    if (!stripeResp.ok || !stripeData.url || !stripeData.id) {
      return res.status(502).json({ error: stripeData.error?.message || 'Stripe could not create checkout session.' });
    }
    return res.json({
      provider: 'stripe',
      reference: stripeData.id,
      checkoutUrl: stripeData.url,
    });
  } catch (err) {
    console.error('[payments/checkout] error:', err);
    return res.status(502).json({ error: 'Unable to reach payment provider right now.' });
  }
});

app.get('/api/payments/verify', async (req, res) => {
  try {
    const provider = String(req.query.provider || '').toLowerCase();
    const reference = String(req.query.reference || '').trim();
    if (!SAFE_REF_REGEX.test(reference)) {
      return res.status(400).json({ error: 'Invalid payment reference format.' });
    }

    if (provider === 'paystack') {
      const key = process.env.PAYSTACK_SECRET_KEY?.trim();
      if (!key) return res.status(503).json({ error: 'Paystack is not configured on the server.' });
      const resp = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
        headers: { Authorization: `Bearer ${key}` },
      });
      const json = (await resp.json()) as {
        status?: boolean;
        message?: string;
        data?: { status?: string; amount?: number; currency?: string; reference?: string };
      };
      if (!resp.ok || !json.status || !json.data) {
        return res.status(502).json({ error: json.message || 'Could not verify Paystack transaction.' });
      }
      const paid = json.data.status === 'success';
      return res.json({
        paid,
        provider: 'paystack',
        reference: json.data.reference || reference,
        amount: typeof json.data.amount === 'number' ? json.data.amount / 100 : 0,
        currency: json.data.currency || 'USD',
      });
    }

    if (provider === 'stripe') {
      const key = process.env.STRIPE_SECRET_KEY?.trim();
      if (!key) return res.status(503).json({ error: 'Stripe is not configured on the server.' });
      const resp = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(reference)}`, {
        headers: { Authorization: `Bearer ${key}` },
      });
      const json = (await resp.json()) as {
        id?: string;
        payment_status?: string;
        amount_total?: number;
        currency?: string;
        error?: { message?: string };
      };
      if (!resp.ok || !json.id) {
        return res.status(502).json({ error: json.error?.message || 'Could not verify Stripe session.' });
      }
      return res.json({
        paid: json.payment_status === 'paid',
        provider: 'stripe',
        reference: json.id,
        amount: typeof json.amount_total === 'number' ? json.amount_total / 100 : 0,
        currency: (json.currency || 'usd').toUpperCase(),
      });
    }

    return res.status(400).json({ error: 'Provider must be paystack or stripe.' });
  } catch (err) {
    console.error('[payments/verify] error:', err);
    return res.status(502).json({ error: 'Payment verification failed.' });
  }
});

// Paystack HMAC SHA-512 signed webhook endpoint
app.post('/api/payments/webhook/paystack', (req: express.Request & { rawBody?: Buffer }, res) => {
  const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
  const signature = String(req.headers['x-paystack-signature'] || '');
  if (!secret || !signature || !req.rawBody) {
    return res.status(401).json({ error: 'Unauthorized webhook signature.' });
  }
  const expected = crypto.createHmac('sha512', secret).update(req.rawBody).digest('hex');
  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return res.status(401).json({ error: 'Invalid signature.' });
  }
  const event = req.body as { event?: string; data?: { reference?: string } };
  if (event?.event === 'charge.success' && event.data?.reference) {
    console.log(`[paystack webhook] charge.success ref=${event.data.reference}`);
  }
  return res.status(200).json({ received: true });
});

// Search engine discovery routes (Google & Bing)
app.get('/robots.txt', (req, res) => {
  const origin = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
  res.type('text/plain').send(
    [
      'User-agent: *',
      'Allow: /',
      '',
      'User-agent: Googlebot',
      'Allow: /',
      '',
      'User-agent: Bingbot',
      'Allow: /',
      '',
      `Sitemap: ${origin.replace(/\/$/, '')}/sitemap.xml`,
      '',
    ].join('\n'),
  );
});

app.get('/sitemap.xml', (req, res) => {
  const origin = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
  const lastmod = new Date().toISOString().split('T')[0];
  res.type('application/xml').send(
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${origin}/</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>`,
  );
});

// AI-powered matchmaking endpoint (Interactions API + structured JSON)
app.post('/api/matchmaking', async (req, res) => {
  try {
    const { userBio, interests, lookingFor, candidates } = req.body ?? {};
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      });
    }
    if (!Array.isArray(candidates) || candidates.length === 0) {
      return res.status(400).json({ error: 'At least one community profile is required for matchmaking.' });
    }

    const safeBio = String(userBio || 'Open to warm conversation and new friends.').slice(0, 400);
    const safeInterests = Array.isArray(interests)
      ? interests.map((i) => String(i).slice(0, 40)).slice(0, 10)
      : [];
    const safeIntent = String(lookingFor || 'friends').slice(0, 40);
    const safeCandidates = candidates.slice(0, 12).map((c) => ({
      id: String(c.id || '').slice(0, 80),
      displayName: String(c.displayName || '').slice(0, 80),
      bio: String(c.bio || '').slice(0, 300),
      interests: Array.isArray(c.interests) ? c.interests.map((x: unknown) => String(x).slice(0, 40)).slice(0, 8) : [],
      lookingFor: String(c.lookingFor || 'friends').slice(0, 30),
    }));

    const prompt = [
      `Match this Kith member with the best people for making genuine friends, getting along, or compatible dating.`,
      `Member profile:`,
      `- Looking for: ${safeIntent}`,
      `- Bio: ${safeBio}`,
      `- Interests: ${safeInterests.join(', ') || 'not specified'}`,
      ``,
      `Candidates JSON:`,
      JSON.stringify(safeCandidates),
      ``,
      `Return one match entry per candidate, ordered from strongest chemistry and shared warmth to lowest.`,
      `Keep every reason concise, kind, and human (under 28 words).`,
      `Write a warm, natural icebreaker message they could actually send right now.`,
    ].join('\n');

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      system_instruction:
        'You are the friendly matchmaking engine for Kith, a calm, privacy-first platform focused on helping people make genuine friends and get along. Avoid cliché hype, robotic buzzwords, or overly intense dating rhetoric.',
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            matches: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  compatibility: { type: 'integer' },
                  sharedGround: { type: 'string' },
                  reason: { type: 'string' },
                  icebreaker: { type: 'string' },
                  suggestedRoom: { type: 'string' },
                },
                required: ['id', 'compatibility', 'sharedGround', 'reason', 'icebreaker', 'suggestedRoom'],
              },
            },
          },
          required: ['matches'],
        },
      },
    });

    const raw = interaction.output_text?.trim() || '{"matches":[]}';
    const parsed = JSON.parse(raw);
    return res.json(parsed);
  } catch (err) {
    console.error('[matchmaking] error:', err);
    const message = err instanceof Error ? err.message : 'Matchmaking request failed.';
    return res.status(502).json({ error: message });
  }
});

// AI trivia question generator endpoint
app.post('/api/trivia/generate', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      });
    }
    const topic = String(req.body?.topic || 'Music, Film & Everyday Curiosity').slice(0, 100);
    const count = Math.min(Math.max(Number(req.body?.count) || 5, 3), 8);

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Create ${count} engaging, friendly trivia questions about "${topic}". Each question must have exactly 4 short answer choices and a 0-based correctIndex (0-3). Mix difficulty so friends playing together have fun.`,
      system_instruction: 'Write crisp, accurate trivia questions with zero trick wording.',
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            topic: { type: 'string' },
            questions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  question: { type: 'string' },
                  options: { type: 'array', items: { type: 'string' } },
                  correctIndex: { type: 'integer' },
                },
                required: ['question', 'options', 'correctIndex'],
              },
            },
          },
          required: ['topic', 'questions'],
        },
      },
    });

    const raw = interaction.output_text?.trim() || '{"topic":"","questions":[]}';
    const parsed = JSON.parse(raw);
    return res.json(parsed);
  } catch (err) {
    console.error('[trivia/generate] error:', err);
    const message = err instanceof Error ? err.message : 'Trivia generation failed.';
    return res.status(502).json({ error: message });
  }
});

// HTTP Server + WebSocket Server on the same port (3000)
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

interface ConnectedClient {
  ws: WebSocket;
  clientId: string;
  userId: string;
  displayName: string;
  avatarUrl: string;
  roomId: string;
  inVoice: boolean;
  muted: boolean;
  cameraOn: boolean;
}

interface MeteredState {
  totalBytes: number;
  messageCount: number;
  fileCount: number;
}

const clients = new Map<string, ConnectedClient>();
const roomMeter: MeteredState = {
  totalBytes: 0,
  messageCount: 0,
  fileCount: 0,
};

// Real-time room-scoped recent message ring buffer for late joiners (encrypted payloads only)
const roomMessageBuffers = new Map<string, Array<Record<string, unknown>>>();

// --- Server-Authoritative Poker Engine (Texas Hold'em) ---
interface Card {
  suit: 'S' | 'H' | 'D' | 'C';
  rank: number; // 2..14
  label: string;
}

interface PokerPlayer {
  clientId: string;
  userId: string;
  name: string;
  chips: number;
  bet: number;
  folded: boolean;
  cards: Card[];
}

interface PokerState {
  phase: 'waiting' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
  pot: number;
  currentBet: number;
  activePlayerIndex: number;
  community: Card[];
  deck: Card[];
  players: PokerPlayer[];
  lastAction: string;
  winnerSummary: string | null;
  handNumber: number;
}

const SUITS: Card['suit'][] = ['S', 'H', 'D', 'C'];
const RANK_LABELS: Record<number, string> = {
  2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9',
  10: '10', 11: 'J', 12: 'Q', 13: 'K', 14: 'A',
};

function createShuffledDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (let rank = 2; rank <= 14; rank += 1) {
      deck.push({ suit, rank, label: RANK_LABELS[rank] });
    }
  }
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = deck[i];
    deck[i] = deck[j];
    deck[j] = tmp;
  }
  return deck;
}

function evaluateHandScore(cards: Card[]): { score: number; name: string } {
  const ranks = cards.map((c) => c.rank).sort((a, b) => b - a);
  const rankCounts = new Map<number, number>();
  const suitCounts = new Map<string, number>();
  for (const c of cards) {
    rankCounts.set(c.rank, (rankCounts.get(c.rank) || 0) + 1);
    suitCounts.set(c.suit, (suitCounts.get(c.suit) || 0) + 1);
  }
  const counts = Array.from(rankCounts.values()).sort((a, b) => b - a);
  const isFlush = Array.from(suitCounts.values()).some((n) => n >= 5);
  const uniqueRanks = Array.from(new Set(ranks));
  let isStraight = false;
  for (let i = 0; i <= uniqueRanks.length - 5; i += 1) {
    if (uniqueRanks[i] - uniqueRanks[i + 4] === 4) {
      isStraight = true;
      break;
    }
  }
  if (!isStraight && uniqueRanks.includes(14) && [5, 4, 3, 2].every((r) => uniqueRanks.includes(r))) {
    isStraight = true;
  }
  const high = ranks[0] || 0;
  if (isFlush && isStraight) return { score: 800 + high, name: 'Straight Flush' };
  if (counts[0] === 4) return { score: 700 + high, name: 'Four of a Kind' };
  if (counts[0] === 3 && counts[1] >= 2) return { score: 600 + high, name: 'Full House' };
  if (isFlush) return { score: 500 + high, name: 'Flush' };
  if (isStraight) return { score: 400 + high, name: 'Straight' };
  if (counts[0] === 3) return { score: 300 + high, name: 'Three of a Kind' };
  if (counts[0] === 2 && counts[1] === 2) return { score: 200 + high, name: 'Two Pair' };
  if (counts[0] === 2) return { score: 100 + high, name: 'One Pair' };
  return { score: high, name: `High Card ${RANK_LABELS[high] || ''}`.trim() };
}

const pokerState: PokerState = {
  phase: 'waiting',
  pot: 0,
  currentBet: 0,
  activePlayerIndex: 0,
  community: [],
  deck: [],
  players: [],
  lastAction: 'Join the table to deal a friendly hand.',
  winnerSummary: null,
  handNumber: 0,
};

function sanitizePokerForClient(viewerClientId: string) {
  return {
    phase: pokerState.phase,
    pot: pokerState.pot,
    currentBet: pokerState.currentBet,
    activePlayerIndex: pokerState.activePlayerIndex,
    community: pokerState.community,
    lastAction: pokerState.lastAction,
    winnerSummary: pokerState.winnerSummary,
    handNumber: pokerState.handNumber,
    players: pokerState.players.map((p) => ({
      clientId: p.clientId,
      userId: p.userId,
      name: p.name,
      chips: p.chips,
      bet: p.bet,
      folded: p.folded,
      cards:
        pokerState.phase === 'showdown' || p.clientId === viewerClientId
          ? p.cards
          : p.cards.map(() => ({ suit: 'S' as const, rank: 0, label: '?' })),
    })),
  };
}

function broadcastPoker() {
  for (const client of clients.values()) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(JSON.stringify({ type: 'poker:state', state: sanitizePokerForClient(client.clientId) }));
    }
  }
}

function advancePokerPhase() {
  const active = pokerState.players.filter((p) => !p.folded);
  if (active.length <= 1) {
    pokerState.phase = 'showdown';
    const winner = active[0];
    if (winner) {
      winner.chips += pokerState.pot;
      pokerState.winnerSummary = `${winner.name} wins ${pokerState.pot} chips (uncontested).`;
    }
    pokerState.pot = 0;
    return;
  }

  for (const p of pokerState.players) p.bet = 0;
  pokerState.currentBet = 0;

  if (pokerState.phase === 'preflop') {
    pokerState.phase = 'flop';
    pokerState.community.push(pokerState.deck.pop()!, pokerState.deck.pop()!, pokerState.deck.pop()!);
    pokerState.lastAction = 'Flop dealt.';
  } else if (pokerState.phase === 'flop') {
    pokerState.phase = 'turn';
    pokerState.community.push(pokerState.deck.pop()!);
    pokerState.lastAction = 'Turn dealt.';
  } else if (pokerState.phase === 'turn') {
    pokerState.phase = 'river';
    pokerState.community.push(pokerState.deck.pop()!);
    pokerState.lastAction = 'River dealt.';
  } else if (pokerState.phase === 'river') {
    pokerState.phase = 'showdown';
    let bestPlayer = active[0];
    let bestEval = evaluateHandScore([...active[0].cards, ...pokerState.community]);
    for (let i = 1; i < active.length; i += 1) {
      const ev = evaluateHandScore([...active[i].cards, ...pokerState.community]);
      if (ev.score > bestEval.score) {
        bestEval = ev;
        bestPlayer = active[i];
      }
    }
    bestPlayer.chips += pokerState.pot;
    pokerState.winnerSummary = `${bestPlayer.name} wins ${pokerState.pot} chips with ${bestEval.name}.`;
    pokerState.lastAction = pokerState.winnerSummary;
    pokerState.pot = 0;
  }

  const nextIdx = pokerState.players.findIndex((p) => !p.folded);
  pokerState.activePlayerIndex = nextIdx >= 0 ? nextIdx : 0;
}

// --- Server-Authoritative Trivia Engine ---
interface TriviaQuestion {
  question: string;
  options: string[];
  correctIndex: number;
}

interface TriviaState {
  topic: string;
  status: 'lobby' | 'question' | 'reveal' | 'finished';
  questionIndex: number;
  questions: TriviaQuestion[];
  scores: Record<string, { name: string; score: number }>;
  answeredBy: Record<string, number>;
  startedAt: number | null;
}

const DEFAULT_TRIVIA: TriviaQuestion[] = [
  {
    question: 'Which city is home to the world’s first public library?',
    options: ['Alexandria', 'Baghdad', 'Pergamum', 'Athens'],
    correctIndex: 0,
  },
  {
    question: 'What is the only planet in our solar system that spins clockwise?',
    options: ['Mars', 'Venus', 'Neptune', 'Mercury'],
    correctIndex: 1,
  },
  {
    question: 'In standard music notation, how many lines make up a staff?',
    options: ['4', '5', '6', '7'],
    correctIndex: 1,
  },
  {
    question: 'Which element has the chemical symbol Au?',
    options: ['Silver', 'Argon', 'Gold', 'Aluminum'],
    correctIndex: 2,
  },
  {
    question: 'Which board game has players building settlements and trading wool, brick, and ore?',
    options: ['Carcassonne', 'Catan', 'Azul', 'Ticket to Ride'],
    correctIndex: 1,
  },
];

const triviaState: TriviaState = {
  topic: 'General Curiosity',
  status: 'lobby',
  questionIndex: 0,
  questions: DEFAULT_TRIVIA,
  scores: {},
  answeredBy: {},
  startedAt: null,
};

function sanitizeTrivia() {
  const currentQ = triviaState.questions[triviaState.questionIndex];
  return {
    topic: triviaState.topic,
    status: triviaState.status,
    questionIndex: triviaState.questionIndex,
    totalQuestions: triviaState.questions.length,
    currentQuestion: currentQ
      ? {
          question: currentQ.question,
          options: currentQ.options,
          correctIndex: triviaState.status === 'reveal' || triviaState.status === 'finished' ? currentQ.correctIndex : null,
        }
      : null,
    scores: Object.entries(triviaState.scores)
      .map(([userId, data]) => ({ userId, ...data }))
      .sort((a, b) => b.score - a.score),
    answeredCount: Object.keys(triviaState.answeredBy).length,
    startedAt: triviaState.startedAt,
  };
}

function broadcastAll(payload: Record<string, unknown>) {
  const data = JSON.stringify(payload);
  for (const client of clients.values()) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(data);
    }
  }
}

function broadcastRoom(roomId: string, payload: Record<string, unknown>, excludeClientId?: string) {
  const data = JSON.stringify(payload);
  for (const client of clients.values()) {
    if (client.roomId === roomId && client.clientId !== excludeClientId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(data);
    }
  }
}

function getRoomPresence(roomId: string) {
  return Array.from(clients.values())
    .filter((c) => c.roomId === roomId)
    .map((c) => ({
      clientId: c.clientId,
      userId: c.userId,
      displayName: c.displayName,
      avatarUrl: c.avatarUrl,
      inVoice: c.inVoice,
      muted: c.muted,
      cameraOn: c.cameraOn,
    }));
}

function broadcastPresence(roomId: string) {
  broadcastRoom(roomId, {
    type: 'presence:update',
    roomId,
    members: getRoomPresence(roomId),
  });
}

function sendMeterUpdate() {
  broadcastAll({
    type: 'meter:update',
    totalBytes: roomMeter.totalBytes,
    totalMb: Number((roomMeter.totalBytes / (1024 * 1024)).toFixed(4)),
    messageCount: roomMeter.messageCount,
    fileCount: roomMeter.fileCount,
  });
}

wss.on('connection', (ws) => {
  const clientId = crypto.randomUUID();
  const state: ConnectedClient = {
    ws,
    clientId,
    userId: `guest-${clientId.slice(0, 6)}`,
    displayName: 'Guest',
    avatarUrl: '',
    roomId: 'hearth',
    inVoice: false,
    muted: false,
    cameraOn: false,
  };
  clients.set(clientId, state);

  ws.send(
    JSON.stringify({
      type: 'connected',
      clientId,
      meter: {
        totalBytes: roomMeter.totalBytes,
        totalMb: Number((roomMeter.totalBytes / (1024 * 1024)).toFixed(4)),
        messageCount: roomMeter.messageCount,
        fileCount: roomMeter.fileCount,
      },
      poker: sanitizePokerForClient(clientId),
      trivia: sanitizeTrivia(),
    }),
  );

  ws.on('message', (rawBuf) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(rawBuf.toString());
    } catch {
      return;
    }
    const type = String(msg.type || '');

    if (type === 'room:join') {
      const prevRoom = state.roomId;
      state.roomId = String(msg.roomId || 'hearth').slice(0, 80);
      if (msg.userId) state.userId = String(msg.userId).slice(0, 128);
      if (msg.displayName) state.displayName = String(msg.displayName).slice(0, 80);
      if (typeof msg.avatarUrl === 'string') state.avatarUrl = msg.avatarUrl.slice(0, 500);
      if (prevRoom && prevRoom !== state.roomId) {
        state.inVoice = false;
        state.cameraOn = false;
        broadcastPresence(prevRoom);
      }
      broadcastPresence(state.roomId);
      const history = roomMessageBuffers.get(state.roomId) || [];
      ws.send(JSON.stringify({ type: 'room:history', roomId: state.roomId, messages: history.slice(-40) }));
      return;
    }

    if (type === 'chat:message') {
      const roomId = String(msg.roomId || state.roomId);
      const payload = (msg.message || {}) as Record<string, unknown>;
      const sizeBytes = Math.max(Number(payload.sizeBytes) || Buffer.byteLength(JSON.stringify(payload)), 64);
      roomMeter.totalBytes += sizeBytes;
      roomMeter.messageCount += 1;

      const buffer = roomMessageBuffers.get(roomId) || [];
      if (!buffer.some((m) => m.id === payload.id)) {
        buffer.push(payload);
        if (buffer.length > 80) buffer.shift();
        roomMessageBuffers.set(roomId, buffer);
      }

      broadcastRoom(roomId, { type: 'chat:message', roomId, message: payload }, clientId);
      sendMeterUpdate();
      return;
    }

    if (type === 'chat:reaction') {
      const roomId = String(msg.roomId || state.roomId);
      broadcastRoom(roomId, {
        type: 'chat:reaction',
        roomId,
        messageId: msg.messageId,
        glyph: msg.glyph,
        userId: state.userId,
      });
      return;
    }

    if (type === 'tip:sent') {
      const roomId = String(msg.roomId || state.roomId);
      broadcastRoom(roomId, {
        type: 'tip:sent',
        roomId,
        fromName: state.displayName,
        toName: String(msg.toName || 'a friend').slice(0, 80),
        amount: Number(msg.amount) || 1,
      });
      return;
    }

    // Voice / Video state + WebRTC Signaling relay
    if (type === 'voice:state') {
      state.inVoice = Boolean(msg.inVoice);
      state.muted = Boolean(msg.muted);
      state.cameraOn = Boolean(msg.cameraOn);
      broadcastPresence(state.roomId);
      if (state.inVoice) {
        broadcastRoom(
          state.roomId,
          { type: 'webrtc:peer-joined', clientId, displayName: state.displayName, userId: state.userId },
          clientId,
        );
      } else {
        broadcastRoom(state.roomId, { type: 'webrtc:peer-left', clientId }, clientId);
      }
      return;
    }

    if (type === 'webrtc:offer' || type === 'webrtc:answer' || type === 'webrtc:ice') {
      const targetClientId = String(msg.targetClientId || '');
      const target = clients.get(targetClientId);
      if (target && target.ws.readyState === WebSocket.OPEN) {
        target.ws.send(
          JSON.stringify({
            type,
            fromClientId: clientId,
            fromName: state.displayName,
            sdp: msg.sdp,
            candidate: msg.candidate,
          }),
        );
      }
      return;
    }

    // Decentralized file manifest announcement & metered chunk relay
    if (type === 'file:announce') {
      const roomId = String(msg.roomId || state.roomId);
      const sizeBytes = Number(msg.sizeBytes) || 0;
      roomMeter.totalBytes += sizeBytes;
      roomMeter.fileCount += 1;
      broadcastRoom(roomId, {
        type: 'file:announce',
        roomId,
        file: msg.file,
      }, clientId);
      sendMeterUpdate();
      return;
    }

    // --- Poker Events ---
    if (type === 'poker:join') {
      const exists = pokerState.players.some((p) => p.clientId === clientId || p.userId === state.userId);
      if (!exists && pokerState.players.length < 6) {
        pokerState.players.push({
          clientId,
          userId: state.userId,
          name: String(msg.displayName || state.displayName).slice(0, 40),
          chips: 500,
          bet: 0,
          folded: false,
          cards: [],
        });
        pokerState.lastAction = `${state.displayName} took a seat.`;
      }
      broadcastPoker();
      return;
    }

    if (type === 'poker:start') {
      if (pokerState.players.length < 1) return;
      pokerState.deck = createShuffledDeck();
      pokerState.community = [];
      pokerState.pot = 0;
      pokerState.currentBet = 20;
      pokerState.winnerSummary = null;
      pokerState.handNumber += 1;
      pokerState.phase = 'preflop';
      for (const p of pokerState.players) {
        if (p.chips < 20) p.chips = 500;
        p.folded = false;
        p.bet = 20;
        p.chips -= 20;
        pokerState.pot += 20;
        p.cards = [pokerState.deck.pop()!, pokerState.deck.pop()!];
      }
      pokerState.activePlayerIndex = 0;
      pokerState.lastAction = `Hand #${pokerState.handNumber} dealt (20 chip ante).`;
      broadcastPoker();
      return;
    }

    if (type === 'poker:action') {
      const player = pokerState.players[pokerState.activePlayerIndex];
      if (!player || player.clientId !== clientId || pokerState.phase === 'waiting' || pokerState.phase === 'showdown') {
        return;
      }
      const action = String(msg.action || 'check');
      if (action === 'fold') {
        player.folded = true;
        pokerState.lastAction = `${player.name} folded.`;
      } else if (action === 'raise') {
        const raiseAmt = Math.min(Math.max(Number(msg.amount) || 40, 20), player.chips);
        player.chips -= raiseAmt;
        player.bet += raiseAmt;
        pokerState.pot += raiseAmt;
        pokerState.currentBet = Math.max(pokerState.currentBet, player.bet);
        pokerState.lastAction = `${player.name} raised ${raiseAmt} chips.`;
      } else {
        const toCall = Math.max(0, pokerState.currentBet - player.bet);
        const paid = Math.min(toCall, player.chips);
        player.chips -= paid;
        player.bet += paid;
        pokerState.pot += paid;
        pokerState.lastAction = paid > 0 ? `${player.name} called ${paid}.` : `${player.name} checked.`;
      }

      // Move to next active player or advance street
      const activeIndices = pokerState.players
        .map((p, idx) => (!p.folded ? idx : -1))
        .filter((i) => i >= 0);

      if (activeIndices.length <= 1) {
        advancePokerPhase();
      } else {
        const currentPos = activeIndices.indexOf(pokerState.activePlayerIndex);
        if (currentPos === activeIndices.length - 1) {
          advancePokerPhase();
        } else {
          pokerState.activePlayerIndex = activeIndices[currentPos + 1];
        }
      }
      broadcastPoker();
      return;
    }

    // --- Trivia Events ---
    if (type === 'trivia:join') {
      if (!triviaState.scores[state.userId]) {
        triviaState.scores[state.userId] = { name: String(msg.displayName || state.displayName).slice(0, 40), score: 0 };
      }
      broadcastAll({ type: 'trivia:state', state: sanitizeTrivia() });
      return;
    }

    if (type === 'trivia:loadPack' && Array.isArray(msg.questions) && msg.questions.length > 0) {
      triviaState.topic = String(msg.topic || 'Custom Pack').slice(0, 80);
      triviaState.questions = msg.questions.slice(0, 10).map((q: Record<string, unknown>) => ({
        question: String(q.question || '').slice(0, 240),
        options: Array.isArray(q.options) ? q.options.map((o) => String(o).slice(0, 80)).slice(0, 4) : ['A', 'B', 'C', 'D'],
        correctIndex: Math.min(Math.max(Number(q.correctIndex) || 0, 0), 3),
      }));
      triviaState.questionIndex = 0;
      triviaState.answeredBy = {};
      triviaState.status = 'question';
      triviaState.startedAt = Date.now();
      broadcastAll({ type: 'trivia:state', state: sanitizeTrivia() });
      return;
    }

    if (type === 'trivia:start') {
      triviaState.questionIndex = 0;
      triviaState.answeredBy = {};
      triviaState.status = 'question';
      triviaState.startedAt = Date.now();
      for (const k of Object.keys(triviaState.scores)) {
        triviaState.scores[k].score = 0;
      }
      broadcastAll({ type: 'trivia:state', state: sanitizeTrivia() });
      return;
    }

    if (type === 'trivia:answer') {
      if (triviaState.status !== 'question') return;
      const choice = Number(msg.choice);
      if (triviaState.answeredBy[state.userId] !== undefined) return;
      triviaState.answeredBy[state.userId] = choice;
      const q = triviaState.questions[triviaState.questionIndex];
      if (!triviaState.scores[state.userId]) {
        triviaState.scores[state.userId] = { name: state.displayName, score: 0 };
      }
      if (q && choice === q.correctIndex) {
        triviaState.scores[state.userId].score += 100;
      }
      triviaState.status = 'reveal';
      broadcastAll({ type: 'trivia:state', state: sanitizeTrivia() });
      return;
    }

    if (type === 'trivia:next') {
      if (triviaState.questionIndex + 1 < triviaState.questions.length) {
        triviaState.questionIndex += 1;
        triviaState.answeredBy = {};
        triviaState.status = 'question';
        triviaState.startedAt = Date.now();
      } else {
        triviaState.status = 'finished';
      }
      broadcastAll({ type: 'trivia:state', state: sanitizeTrivia() });
    }
  });

  ws.on('close', () => {
    clients.delete(clientId);
    const pIdx = pokerState.players.findIndex((p) => p.clientId === clientId);
    if (pIdx >= 0) {
      pokerState.players.splice(pIdx, 1);
      if (pokerState.activePlayerIndex >= pokerState.players.length) {
        pokerState.activePlayerIndex = 0;
      }
      broadcastPoker();
    }
    broadcastRoom(state.roomId, { type: 'webrtc:peer-left', clientId });
    broadcastPresence(state.roomId);
  });
});

async function start() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Kith server listening on http://localhost:${PORT}`);
  });
}

void start();

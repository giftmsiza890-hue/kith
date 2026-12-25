export type ThemeId = 'obsidian' | 'slate' | 'ember' | 'paper';

export type NavSection =
  | 'rooms'
  | 'match'
  | 'games'
  | 'files'
  | 'wallet'
  | 'verify'
  | 'moderation';

export interface PublicProfile {
  uid: string;
  displayName: string;
  handle: string;
  bio: string;
  interests: string[];
  lookingFor: 'friends' | 'dating' | 'both' | 'gaming';
  avatarUrl: string;
  themePreference: ThemeId;
  zkVerified: boolean;
  zkCommitment: string;
  updatedAt: string;
}

export interface Room {
  id: string;
  name: string;
  topic: string;
  kind: 'chat' | 'voice' | 'dating' | 'games';
  ownerId: string;
  keyFingerprint: string;
  disappearSeconds: number;
  slowModeSeconds: number;
  kindnessFilter: boolean;
  pinnedMessageId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RoomMessage {
  id: string;
  roomId: string;
  authorId: string;
  authorName: string;
  authorAvatar?: string;
  ciphertext: string;
  iv: string;
  keyFingerprint: string;
  sizeBytes: number;
  kind: 'text' | 'file' | 'tip' | 'system';
  expiresAtMs?: number;
  createdAt: string;
  // Decrypted client-side convenience field (never sent plaintext to server)
  plaintext?: string;
  reactions?: Record<string, string[]>;
}

export interface RoomMember {
  clientId: string;
  userId: string;
  displayName: string;
  avatarUrl: string;
  inVoice: boolean;
  muted: boolean;
  cameraOn: boolean;
}

export interface CustomEmoji {
  id: string;
  ownerId: string;
  shortcode: string;
  label: string;
  glyph: string;
  accent: string;
  createdAt: string;
}

export interface SharedFileItem {
  id: string;
  ownerId: string;
  ownerName: string;
  cid: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  roomId: string;
  encrypted: boolean;
  createdAt: string;
  localUrl?: string;
}

export interface ModerationEntry {
  id: string;
  roomId: string;
  actorId: string;
  targetName: string;
  action: 'mute' | 'kick' | 'delete' | 'report' | 'slowmode' | 'filter';
  reason: string;
  createdAt: string;
}

export interface LedgerEntry {
  id: string;
  ownerId: string;
  kind: 'mb_earning' | 'tip_sent' | 'tip_received' | 'payout_request';
  amountUsd: number;
  mbDelta: number;
  description: string;
  counterparty?: string;
  createdAt: string;
}

export interface PayoutRequest {
  id: string;
  ownerId: string;
  amountUsd: number;
  method: 'bank_ach' | 'instant_debit' | 'mobile_money' | 'usdc_offramp';
  destinationLabel: string;
  status: 'pending' | 'processing' | 'settled' | 'cancelled';
  createdAt: string;
}

export interface MatchCandidate {
  id: string;
  displayName: string;
  handle: string;
  bio: string;
  interests: string[];
  lookingFor: 'friends' | 'dating' | 'both' | 'gaming';
  avatarUrl: string;
  zkVerified: boolean;
}

export interface MatchResult {
  id: string;
  compatibility: number;
  sharedGround: string;
  reason: string;
  icebreaker: string;
  suggestedRoom: string;
}

export interface PokerCard {
  suit: 'S' | 'H' | 'D' | 'C';
  rank: number;
  label: string;
}

export interface PokerViewState {
  phase: 'waiting' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
  pot: number;
  currentBet: number;
  activePlayerIndex: number;
  community: PokerCard[];
  lastAction: string;
  winnerSummary: string | null;
  handNumber: number;
  players: Array<{
    clientId: string;
    userId: string;
    name: string;
    chips: number;
    bet: number;
    folded: boolean;
    cards: PokerCard[];
  }>;
}

export interface TriviaViewState {
  topic: string;
  status: 'lobby' | 'question' | 'reveal' | 'finished';
  questionIndex: number;
  totalQuestions: number;
  currentQuestion: {
    question: string;
    options: string[];
    correctIndex: number | null;
  } | null;
  scores: Array<{ userId: string; name: string; score: number }>;
  answeredCount: number;
  startedAt: number | null;
}

export interface ToastNotice {
  id: string;
  title: string;
  body: string;
  tone?: 'neutral' | 'accent' | 'warn' | 'danger';
}

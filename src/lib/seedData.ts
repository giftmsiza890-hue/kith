import { CustomEmoji, Room, ThemeId } from './types';

export const HERO_LOUNGE_IMAGE = '/src/assets/images/kith_hero_lounge_1798236449885.jpg';

export const THEME_OPTIONS: Array<{ id: ThemeId; name: string; note: string; swatch: string; bg: string }> = [
  { id: 'obsidian', name: 'Obsidian', note: 'Dark charcoal · Sage accent', swatch: '#38c69a', bg: '#0b0d10' },
  { id: 'slate', name: 'Slate', note: 'Deep cool blue · Mist accent', swatch: '#68b5e8', bg: '#0f1419' },
  { id: 'ember', name: 'Ember', note: 'Warm dark espresso · Amber accent', swatch: '#e09f67', bg: '#110e0d' },
  { id: 'paper', name: 'Paper', note: 'Calm light mode · Forest accent', swatch: '#188a67', bg: '#f6f7f8' },
];

export const DEFAULT_ROOMS: Room[] = [
  {
    id: 'hearth',
    name: 'Hearth',
    topic: 'Low-pressure introductions, making friends, and everyday wins.',
    kind: 'chat',
    ownerId: 'system',
    keyFingerprint: 'A91C-4B20-E712-9C0F',
    disappearSeconds: 0,
    slowModeSeconds: 0,
    kindnessFilter: true,
    createdAt: '2026-12-25T10:00:00.000Z',
    updatedAt: '2026-12-25T10:00:00.000Z',
  },
  {
    id: 'late-voice',
    name: 'Quiet Voice',
    topic: 'Open audio and video lounge for hanging out without pressure.',
    kind: 'voice',
    ownerId: 'system',
    keyFingerprint: 'D408-7F3A-219E-5B44',
    disappearSeconds: 0,
    slowModeSeconds: 0,
    kindnessFilter: true,
    createdAt: '2026-12-25T10:00:00.000Z',
    updatedAt: '2026-12-25T10:00:00.000Z',
  },
  {
    id: 'first-spark',
    name: 'First Spark',
    topic: 'Intentional dating conversations that start with friendship.',
    kind: 'dating',
    ownerId: 'system',
    keyFingerprint: '7C11-9E2D-044B-8A10',
    disappearSeconds: 3600,
    slowModeSeconds: 5,
    kindnessFilter: true,
    createdAt: '2026-12-25T10:00:00.000Z',
    updatedAt: '2026-12-25T10:00:00.000Z',
  },
  {
    id: 'card-table',
    name: 'Card Table',
    topic: 'Friendly Texas Hold’em rounds and late-night trivia nights.',
    kind: 'games',
    ownerId: 'system',
    keyFingerprint: '3F88-10CA-B221-6E07',
    disappearSeconds: 0,
    slowModeSeconds: 0,
    kindnessFilter: true,
    createdAt: '2026-12-25T10:00:00.000Z',
    updatedAt: '2026-12-25T10:00:00.000Z',
  },
];

export const DEFAULT_CUSTOM_EMOJIS: CustomEmoji[] = [
  { id: 'e-warm', ownerId: 'system', shortcode: 'warm', label: 'Warm', glyph: '☀', accent: '#e09f67', createdAt: '2026-12-25T10:00:00.000Z' },
  { id: 'e-cheer', ownerId: 'system', shortcode: 'cheer', label: 'Cheer', glyph: '✦', accent: '#38c69a', createdAt: '2026-12-25T10:00:00.000Z' },
  { id: 'e-tea', ownerId: 'system', shortcode: 'tea', label: 'Tea Time', glyph: '☕', accent: '#d99b3d', createdAt: '2026-12-25T10:00:00.000Z' },
  { id: 'e-lock', ownerId: 'system', shortcode: 'sealed', label: 'Sealed', glyph: '◆', accent: '#68b5e8', createdAt: '2026-12-25T10:00:00.000Z' },
  { id: 'e-wave', ownerId: 'system', shortcode: 'wave', label: 'Hello', glyph: '👋', accent: '#38c69a', createdAt: '2026-12-25T10:00:00.000Z' },
  { id: 'e-laugh', ownerId: 'system', shortcode: 'haha', label: 'Laugh', glyph: '😄', accent: '#e0b454', createdAt: '2026-12-25T10:00:00.000Z' },
];

// Gentle client-side kindness filter word list (optional room toggle)
export const KINDNESS_BLOCKLIST = ['idiot', 'stupid', 'loser', 'shut up', 'hate you', 'scam'];

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

import type { CalEvent, SandboxState } from '../sandbox/types';

export const SEED_DAY = '2026-07-18';

const SEED_EVENTS: readonly CalEvent[] = [
  {
    id: 'daily-briefing',
    kind: 'event',
    title: 'daily briefing',
    start: `${SEED_DAY}T08:30:00`,
    end: `${SEED_DAY}T09:00:00`,
    emoji: '☕',
  },
  {
    id: 'morning-planning',
    kind: 'block',
    title: 'morning planning',
    start: `${SEED_DAY}T09:15:00`,
    end: `${SEED_DAY}T10:15:00`,
    emoji: '📝',
  },
  {
    id: 'meeting-dean',
    kind: 'event',
    title: 'meeting with Dean',
    start: `${SEED_DAY}T11:00:00`,
    end: `${SEED_DAY}T11:15:00`,
    location: 'Home video call · external meeting',
    body: 'External meeting held by video call.',
    emoji: '🤝',
  },
  {
    id: 'family-lunch',
    kind: 'event',
    title: 'lunch with wife and toddler',
    start: `${SEED_DAY}T11:30:00`,
    end: `${SEED_DAY}T12:30:00`,
    location: 'Osteria Uno · off-site',
    emoji: '🍝',
  },
  {
    id: 'weekly-review',
    kind: 'event',
    title: 'weekly review',
    start: `${SEED_DAY}T13:15:00`,
    end: `${SEED_DAY}T13:30:00`,
    emoji: '🗒️',
  },
  {
    id: 'afternoon-admin',
    kind: 'block',
    title: 'afternoon admin',
    start: `${SEED_DAY}T15:00:00`,
    end: `${SEED_DAY}T15:30:00`,
    emoji: '📝',
  },
  {
    id: 'daycare-pickup',
    kind: 'event',
    title: 'daycare pickup',
    start: `${SEED_DAY}T16:30:00`,
    end: `${SEED_DAY}T17:00:00`,
    emoji: '🧸',
  },
  {
    id: 'sunday-reset',
    kind: 'block',
    title: 'Sunday reset',
    start: '2026-07-19T11:00:00',
    end: '2026-07-19T12:00:00',
    emoji: '🧺',
  },
  {
    id: 'monday-check-in',
    kind: 'event',
    title: 'Monday project check-in',
    start: '2026-07-20T11:00:00',
    end: '2026-07-20T11:30:00',
    emoji: '💬',
  },

  // Mon Jul 13 — start of the demo week
  { id: 'mon-standup', kind: 'event', title: 'team standup', start: '2026-07-13T08:30:00', end: '2026-07-13T09:00:00', emoji: '💬' },
  { id: 'mon-focus-arch', kind: 'block', title: 'focus: architecture', start: '2026-07-13T09:30:00', end: '2026-07-13T11:00:00', emoji: '📝' },
  { id: 'mon-1on1', kind: 'event', title: '1:1 with manager', start: '2026-07-13T13:00:00', end: '2026-07-13T14:00:00', emoji: '💬' },
  { id: 'mon-swim', kind: 'event', title: 'toddler swim class', start: '2026-07-13T16:00:00', end: '2026-07-13T16:30:00', emoji: '🧸' },

  // Tue Jul 14
  { id: 'tue-triage', kind: 'block', title: 'inbox triage', start: '2026-07-14T09:00:00', end: '2026-07-14T09:30:00', emoji: '📝' },
  { id: 'tue-design', kind: 'event', title: 'design review', start: '2026-07-14T10:00:00', end: '2026-07-14T11:30:00', emoji: '🗒️' },
  { id: 'tue-sprint-plan', kind: 'event', title: 'sprint planning', start: '2026-07-14T14:00:00', end: '2026-07-14T15:00:00', emoji: '📝' },
  { id: 'tue-grocery', kind: 'event', title: 'grocery run', start: '2026-07-14T17:30:00', end: '2026-07-14T18:00:00', emoji: '🧺' },

  // Wed Jul 15
  { id: 'wed-standup', kind: 'event', title: 'midweek standup', start: '2026-07-15T08:45:00', end: '2026-07-15T09:15:00', emoji: '💬' },
  { id: 'wed-deep-api', kind: 'block', title: 'deep work: API', start: '2026-07-15T09:30:00', end: '2026-07-15T11:30:00', emoji: '📝' },
  { id: 'wed-catchup', kind: 'event', title: 'catch-up with Priya', start: '2026-07-15T12:30:00', end: '2026-07-15T13:30:00', emoji: '☕' },
  { id: 'wed-roadmap', kind: 'event', title: 'roadmap sync', start: '2026-07-15T15:00:00', end: '2026-07-15T16:00:00', emoji: '🗒️' },

  // Thu Jul 16
  { id: 'thu-customer', kind: 'event', title: 'customer call', start: '2026-07-16T09:00:00', end: '2026-07-16T10:00:00', emoji: '🤝' },
  { id: 'thu-bugtriage', kind: 'block', title: 'focus: bug triage', start: '2026-07-16T10:30:00', end: '2026-07-16T12:00:00', emoji: '📝' },
  { id: 'thu-arch-workshop', kind: 'event', title: 'architecture workshop', start: '2026-07-16T14:00:00', end: '2026-07-16T15:30:00', emoji: '🤝' },
  { id: 'thu-daycare', kind: 'event', title: 'Thursday daycare pickup', start: '2026-07-16T16:30:00', end: '2026-07-16T17:00:00', emoji: '🧸' },

  // Fri Jul 17
  { id: 'fri-standup', kind: 'event', title: 'friday standup', start: '2026-07-17T09:00:00', end: '2026-07-17T09:30:00', emoji: '💬' },
  { id: 'fri-demo-prep', kind: 'block', title: 'demo prep', start: '2026-07-17T10:00:00', end: '2026-07-17T11:00:00', emoji: '📝' },
  { id: 'fri-sprint-demo', kind: 'event', title: 'sprint demo', start: '2026-07-17T13:00:00', end: '2026-07-17T14:00:00', emoji: '🗒️' },
  { id: 'fri-retro', kind: 'event', title: 'team retro', start: '2026-07-17T15:00:00', end: '2026-07-17T15:45:00', emoji: '🗒️' },

  // Sun Jul 19 — top up the weekend (morning kept free for the golden move target)
  { id: 'sun-park', kind: 'event', title: 'family park outing', start: '2026-07-19T13:00:00', end: '2026-07-19T14:00:00', emoji: '🧸' },
  { id: 'sun-mealprep', kind: 'block', title: 'meal prep', start: '2026-07-19T15:30:00', end: '2026-07-19T16:00:00', emoji: '🧺' },
  { id: 'sun-weekahead', kind: 'event', title: 'week ahead planning', start: '2026-07-19T19:00:00', end: '2026-07-19T19:30:00', emoji: '📝' },
];

export function demoSeed(): SandboxState {
  return { events: SEED_EVENTS.map((event) => ({ ...event })) };
}

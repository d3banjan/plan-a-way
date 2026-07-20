import type { CalEvent, SandboxState } from '../sandbox/types';

export interface IcsOptions {
  now?: () => Date;
  calendarId?: string;
  uidDomain?: string;
}

const DEFAULT_UID_DOMAIN = 'plan-a-way.local';
const MAX_UNFOLDED_LINE_OCTETS = 75;
const LOCAL_TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;
const FORBIDDEN_CONTROLS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

const pad = (value: number, width = 2): string => String(value).padStart(width, '0');

const isLeapYear = (year: number): boolean =>
  year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);

const daysInMonth = (year: number, month: number): number => {
  const days = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return days[month - 1] ?? 0;
};

const localTimestamp = (value: string, itemId: string): string => {
  const match = LOCAL_TIMESTAMP.exec(value);
  if (!match) throw new Error(`invalid local timestamp for calendar item "${itemId}"`);

  const [, yearText, monthText, dayText, hourText, minuteText, secondText = '00'] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const valid =
    year > 0 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysInMonth(year, month) &&
    hour >= 0 &&
    hour <= 23 &&
    minute >= 0 &&
    minute <= 59 &&
    second >= 0 &&
    second <= 59;

  if (!valid) throw new Error(`invalid local timestamp for calendar item "${itemId}"`);
  return `${yearText}${monthText}${dayText}T${hourText}${minuteText}${secondText}`;
};

const utcTimestamp = (date: Date): string => {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) {
    throw new Error('invalid DTSTAMP clock value');
  }

  const year = date.getUTCFullYear();
  if (year < 0 || year > 9999) throw new Error('invalid DTSTAMP clock value');
  return `${pad(year, 4)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(
    date.getUTCHours(),
  )}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
};

const assertWellFormedUnicode = (value: string, context: string): void => {
  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index);
    if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!Number.isFinite(next) || next < 0xdc00 || next > 0xdfff) {
        throw new Error(`${context}: malformed Unicode`);
      }
      index += 1;
    } else if (codeUnit >= 0xdc00 && codeUnit <= 0xdfff) {
      throw new Error(`${context}: malformed Unicode`);
    }
  }
};

const assertSafeCharacters = (value: string, context: string): void => {
  assertWellFormedUnicode(value, context);
  if (FORBIDDEN_CONTROLS.test(value)) {
    throw new Error(`${context}: forbidden control character`);
  }
};

const escapeText = (value: string, property: string): string => {
  assertSafeCharacters(value, property);
  return value
    .replace(/\r\n|\r|\n/g, '\n')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
};

const encodeUidPart = (value: string, label: string): string => {
  if (value.length === 0) throw new Error(`UID ${label} must be non-empty`);
  assertSafeCharacters(value, `UID ${label}`);
  return encodeURIComponent(value).replace(/[!'()*]/g, (character) =>
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
};

const uidFor = (eventId: string, options: IcsOptions): string => {
  const id = encodeUidPart(eventId, 'event id');
  const domain = encodeUidPart(options.uidDomain ?? DEFAULT_UID_DOMAIN, 'domain');
  const namespace =
    options.calendarId === undefined
      ? ''
      : `${encodeUidPart(options.calendarId, 'calendar id')}.`;
  return `${id}@${namespace}${domain}`;
};

const summary = (event: CalEvent): string => `${event.emoji ? `${event.emoji} ` : ''}${event.title}`;

const calendarEvent = (event: CalEvent, stamp: string, options: IcsOptions): string[] => {
  if (event.start === null) throw new Error(`calendar item "${event.id}" has no start`);
  const start = localTimestamp(event.start, event.id);
  const lines = [
    'BEGIN:VEVENT',
    `UID:${uidFor(event.id, options)}`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${start}`,
    `SUMMARY:${escapeText(summary(event), 'SUMMARY')}`,
  ];

  if (event.kind === 'note') {
    const description = event.body?.trim() ? event.body : event.title;
    lines.push(`DESCRIPTION:${escapeText(description, 'DESCRIPTION')}`);
  } else {
    if (event.end !== null) {
      const end = localTimestamp(event.end, event.id);
      if (end <= start) throw new Error(`invalid timed interval for calendar item "${event.id}"`);
      lines.push(`DTEND:${end}`);
    }
    if (event.body) lines.push(`DESCRIPTION:${escapeText(event.body, 'DESCRIPTION')}`);
  }

  if (event.location) lines.push(`LOCATION:${escapeText(event.location, 'LOCATION')}`);
  lines.push('END:VEVENT');
  return lines;
};

export function toIcs(state: SandboxState, options: IcsOptions = {}): string {
  const exportable = state.events.filter((event) => event.start !== null);
  if (exportable.length === 0) throw new Error('no exportable calendar items');

  const stamp = utcTimestamp((options.now ?? (() => new Date()))());
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//plan-a-way//EN',
    'CALSCALE:GREGORIAN',
  ];

  for (const event of exportable) lines.push(...calendarEvent(event, stamp, options));

  lines.push('END:VCALENDAR');
  for (const line of lines) {
    let octets = 0;
    for (const character of line) {
      const codePoint = character.codePointAt(0) ?? 0;
      octets += codePoint <= 0x7f
        ? 1
        : codePoint <= 0x7ff
          ? 2
          : codePoint <= 0xffff
            ? 3
            : 4;
    }
    if (octets > MAX_UNFOLDED_LINE_OCTETS) {
      const property = line.slice(0, line.indexOf(':')) || 'calendar';
      throw new Error(
        `${property} content line exceeds ${MAX_UNFOLDED_LINE_OCTETS} UTF-8 octets; line folding is not enabled`,
      );
    }
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function downloadIcs(
  state: SandboxState,
  filename = 'plan-a-way.ics',
  options: IcsOptions = {},
): void {
  const contents = toIcs(state, options);
  const blob = new Blob([contents], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  let anchor: HTMLAnchorElement | undefined;

  try {
    anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
  } finally {
    anchor?.remove();
    URL.revokeObjectURL(url);
  }
}

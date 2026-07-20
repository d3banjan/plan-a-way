// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadIcs, toIcs, type IcsOptions } from './ics';
import type { CalEvent, SandboxState } from '../sandbox/types';

const FIXED_NOW = new Date('2026-07-18T12:34:56.789Z');
const options: IcsOptions = { now: () => FIXED_NOW };

const timedEvent = (overrides: Partial<CalEvent> = {}): CalEvent => ({
  id: 'event-1',
  kind: 'event',
  title: 'Dentist; checkup',
  start: '2026-07-18T09:00:00',
  end: '2026-07-18T09:30:00',
  emoji: '🦷',
  ...overrides,
});

const stateWith = (...events: CalEvent[]): SandboxState => ({ events });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('toIcs', () => {
  it('emits one deterministic UTC DTSTAMP for every VEVENT', () => {
    const now = vi.fn(() => FIXED_NOW);
    const ics = toIcs(
      stateWith(
        timedEvent(),
        timedEvent({ id: 'block-1', kind: 'block', title: 'Focus', emoji: undefined }),
      ),
      { now },
    );

    expect(ics.match(/^BEGIN:VEVENT$/gm)).toHaveLength(2);
    expect(ics.match(/^DTSTAMP:20260718T123456Z$/gm)).toHaveLength(2);
    expect(now).toHaveBeenCalledTimes(1);
  });

  it('uses CRLF separators and one trailing CRLF', () => {
    const ics = toIcs(stateWith(timedEvent()), options);

    expect(ics).toMatch(/^BEGIN:VCALENDAR\r\n/);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n\r\n')).toBe(false);
    expect(ics.replaceAll('\r\n', '')).not.toContain('\n');
    expect(ics.replaceAll('\r\n', '')).not.toContain('\r');
    expect(
      ics
        .split('\r\n')
        .filter(Boolean)
        .every((line) => new TextEncoder().encode(line).length <= 75),
    ).toBe(true);
  });

  it('escapes CRLF, bare CR, and LF without allowing property injection', () => {
    const ics = toIcs(
      stateWith(
        timedEvent({
          title: 'A\r\nX-TITLE:owned\rB\nC, D; E\\F',
          location: 'Room\r\nX-LOCATION:owned',
          body: 'Body\rX-BODY:owned',
        }),
      ),
      options,
    );

    expect(ics).toContain('SUMMARY:🦷 A\\nX-TITLE:owned\\nB\\nC\\, D\\; E\\\\F\r\n');
    expect(ics).toContain('LOCATION:Room\\nX-LOCATION:owned\r\n');
    expect(ics).toContain('DESCRIPTION:Body\\nX-BODY:owned\r\n');
    expect(ics.split('\r\n').filter((line) => line.startsWith('X-'))).toEqual([]);
  });

  it('sanitizes the complete UID and keeps it stable', () => {
    const malicious = stateWith(
      timedEvent({ id: 'i\rX:a', title: 'Safe' }),
    );
    const uidOptions: IcsOptions = {
      ...options,
      calendarId: 'c\nX:b',
      uidDomain: 'd\rX:c',
    };

    const first = toIcs(malicious, uidOptions);
    const second = toIcs(malicious, uidOptions);
    const uid = first.split('\r\n').find((line) => line.startsWith('UID:'));

    expect(uid).toBeDefined();
    expect(uid).toBe(second.split('\r\n').find((line) => line.startsWith('UID:')));
    expect(uid).toMatch(/^UID:[A-Za-z0-9._~%-]+@[A-Za-z0-9._~%-]+$/);
    expect(first.split('\r\n').filter((line) => line.startsWith('X-'))).toEqual([]);
  });

  it('uses distinct stable UID namespaces for distinct calendar ids', () => {
    const seed = stateWith(timedEvent({ id: 'same-event' }));
    const first = toIcs(seed, { ...options, calendarId: 'sandbox-a' });
    const again = toIcs(seed, { ...options, calendarId: 'sandbox-a' });
    const second = toIcs(seed, { ...options, calendarId: 'sandbox-b' });
    const uid = (value: string) => value.split('\r\n').find((line) => line.startsWith('UID:'));

    expect(uid(first)).toBe(uid(again));
    expect(uid(first)).not.toBe(uid(second));
  });

  it.each([
    ['empty event id', stateWith(timedEvent({ id: '' })), options],
    ['empty calendar id', stateWith(timedEvent()), { ...options, calendarId: '' }],
    ['empty UID domain', stateWith(timedEvent()), { ...options, uidDomain: '' }],
  ])('rejects %s instead of collapsing UID namespaces', (_label, state, uidOptions) => {
    expect(() => toIcs(state, uidOptions)).toThrow(/UID.*non-empty/i);
  });

  it.each([
    ['summary NUL', { title: 'Bad\u0000title' }, options, /SUMMARY.*control/i],
    ['description vertical tab', { body: 'Bad\u000bbody' }, options, /DESCRIPTION.*control/i],
    ['location DEL', { location: 'Bad\u007flocation' }, options, /LOCATION.*control/i],
    ['summary lone surrogate', { title: 'Bad\ud800title' }, options, /SUMMARY.*Unicode/i],
  ])('rejects unsafe %s text contextually', (_label, overrides, textOptions, pattern) => {
    expect(() => toIcs(stateWith(timedEvent(overrides)), textOptions)).toThrow(pattern);
  });

  it.each([
    ['event id', stateWith(timedEvent({ id: 'bad\ud800' })), options],
    ['calendar id', stateWith(timedEvent()), { ...options, calendarId: 'bad\ud800' }],
    ['UID domain', stateWith(timedEvent()), { ...options, uidDomain: 'bad\ud800' }],
  ])('rejects malformed Unicode in the %s with a contextual UID error', (_label, state, uidOptions) => {
    expect(() => toIcs(state, uidOptions)).toThrow(/UID.*Unicode/i);
  });

  it.each([
    ['event id', stateWith(timedEvent({ id: 'bad\u0000id' })), options],
    ['calendar id', stateWith(timedEvent()), { ...options, calendarId: 'bad\u007fid' }],
    ['UID domain', stateWith(timedEvent()), { ...options, uidDomain: 'bad\u000bdomain' }],
  ])('rejects forbidden controls in the %s with a contextual UID error', (_label, state, uidOptions) => {
    expect(() => toIcs(state, uidOptions)).toThrow(/UID.*control/i);
  });

  it.each([
    ['long ASCII summary', { title: 'x'.repeat(76) }, options, /SUMMARY.*75 UTF-8 octets/i],
    ['multibyte summary', { title: 'é'.repeat(40) }, options, /SUMMARY.*75 UTF-8 octets/i],
    ['long description', { body: 'x'.repeat(76) }, options, /DESCRIPTION.*75 UTF-8 octets/i],
    ['long location', { location: 'x'.repeat(76) }, options, /LOCATION.*75 UTF-8 octets/i],
    ['long event UID', { id: 'x'.repeat(76) }, options, /UID.*75 UTF-8 octets/i],
  ])('rejects an unfolded %s while line folding is deferred', (_label, overrides, textOptions, pattern) => {
    expect(() => toIcs(stateWith(timedEvent(overrides)), textOptions)).toThrow(pattern);
  });

  it('normalizes minute-precision local timestamps and preserves seconds', () => {
    const ics = toIcs(
      stateWith(
        timedEvent({
          start: '2026-07-18T09:05',
          end: '2026-07-18T10:06:07',
        }),
      ),
      options,
    );

    expect(ics).toContain('DTSTART:20260718T090500\r\n');
    expect(ics).toContain('DTEND:20260718T100607\r\n');
  });

  it.each([
    '2026-07-18T09:00:00Z',
    '2026-07-18T09:00:00+02:00',
    '2026-07-18T09:00:00-04:00',
    '2026-07-18T09',
    '2026-02-30T09:00:00',
    '2026-07-18T24:00:00',
  ])('rejects invalid or non-floating start timestamp %s', (start) => {
    expect(() => toIcs(stateWith(timedEvent({ start })), options)).toThrow(
      /invalid local timestamp.*event-1/i,
    );
  });

  it('rejects a malformed timed-item end instead of emitting invalid iCalendar', () => {
    expect(() =>
      toIcs(stateWith(timedEvent({ end: '2026-07-18T09:30:00Z' })), options),
    ).toThrow(/invalid local timestamp.*event-1/i);
  });

  it.each(['2026-07-18T09:00:00', '2026-07-18T08:59:59'])(
    'rejects a non-positive timed interval ending at %s',
    (end) => {
      expect(() => toIcs(stateWith(timedEvent({ end })), options)).toThrow(
        /invalid timed interval.*event-1/i,
      );
    },
  );

  it('emits valid timed ends and omits an absent timed end', () => {
    const ics = toIcs(
      stateWith(timedEvent(), timedEvent({ id: 'no-end', end: null })),
      options,
    );
    const withEnd = ics
      .split('BEGIN:VEVENT')
      .find((entry) => entry.includes('UID:event-1@plan-a-way.local'));
    const withoutEnd = ics
      .split('BEGIN:VEVENT')
      .find((entry) => entry.includes('UID:no-end@plan-a-way.local'));

    expect(withEnd).toContain('DTEND:20260718T093000');
    expect(withoutEnd).not.toContain('DTEND:');
  });

  it('always gives anchored notes a description fallback and never a DTEND', () => {
    const ics = toIcs(
      stateWith(
        {
          id: 'note-body',
          kind: 'note',
          title: 'Call restaurant',
          start: '2026-07-18T08:45',
          end: 'malformed source end',
          body: 'high chairs',
        },
        {
          id: 'note-fallback',
          kind: 'note',
          title: 'Bring the forms',
          start: '2026-07-18T11:00:00',
          end: '2026-07-18T11:30:00',
        },
      ),
      options,
    );
    const notes = ics.split('BEGIN:VEVENT').filter((entry) => entry.includes('kind-never-present'));
    const bodyNote = ics
      .split('BEGIN:VEVENT')
      .find((entry) => entry.includes('UID:note-body@plan-a-way.local'));
    const fallbackNote = ics
      .split('BEGIN:VEVENT')
      .find((entry) => entry.includes('UID:note-fallback@plan-a-way.local'));

    expect(notes).toEqual([]);
    expect(bodyNote).toContain('DESCRIPTION:high chairs');
    expect(bodyNote).not.toContain('DTEND:');
    expect(fallbackNote).toContain('DESCRIPTION:Bring the forms');
    expect(fallbackNote).not.toContain('DTEND:');
  });

  it('throws when the state has no exportable calendar items', () => {
    expect(() => toIcs(stateWith(), options)).toThrow('no exportable calendar items');
    expect(() =>
      toIcs(
        stateWith({ id: 'unscheduled', kind: 'note', title: 'Someday', start: null, end: null }),
        options,
      ),
    ).toThrow('no exportable calendar items');
  });
});

describe('downloadIcs', () => {
  function installDownloadSpies(clickImplementation: () => void = () => undefined) {
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:calendar');
    const revokeObjectURL = vi.fn();
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(clickImplementation);
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    return { createObjectURL, revokeObjectURL, click };
  }

  it('downloads the exact calendar MIME type and revokes its URL', () => {
    const { createObjectURL, revokeObjectURL, click } = installDownloadSpies();

    downloadIcs(stateWith(timedEvent()), 'sandbox.ics', options);

    const blob = createObjectURL.mock.calls[0][0] as Blob;
    const anchor = click.mock.instances[0] as HTMLAnchorElement;
    expect(blob.type).toBe('text/calendar;charset=utf-8');
    expect(anchor.download).toBe('sandbox.ics');
    expect(anchor.href).toBe('blob:calendar');
    expect(revokeObjectURL).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:calendar');
    expect(document.querySelector('a[download="sandbox.ics"]')).toBeNull();
  });

  it('revokes its URL in finally when clicking throws', () => {
    const { revokeObjectURL } = installDownloadSpies(() => {
      throw new Error('click failed');
    });

    expect(() => downloadIcs(stateWith(timedEvent()), 'sandbox.ics', options)).toThrow(
      'click failed',
    );
    expect(revokeObjectURL).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:calendar');
  });

  it('does not create a Blob when nothing is exportable', () => {
    const BlobConstructor = vi.fn();
    vi.stubGlobal('Blob', BlobConstructor);

    expect(() => downloadIcs(stateWith(), 'sandbox.ics', options)).toThrow(
      'no exportable calendar items',
    );
    expect(BlobConstructor).not.toHaveBeenCalled();
  });

  it('leaves no cleanup work when object URL creation fails', () => {
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => {
        throw new Error('URL failed');
      }),
      revokeObjectURL,
    });

    expect(() => downloadIcs(stateWith(timedEvent()), 'sandbox.ics', options)).toThrow(
      'URL failed',
    );
    expect(revokeObjectURL).not.toHaveBeenCalled();
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it.each(['createElement', 'append'])('revokes and removes when %s fails', (stage) => {
    const { revokeObjectURL } = installDownloadSpies();
    const remove = vi.spyOn(HTMLAnchorElement.prototype, 'remove');

    if (stage === 'createElement') {
      vi.spyOn(document, 'createElement').mockImplementation(() => {
        throw new Error('createElement failed');
      });
    } else {
      vi.spyOn(document.body, 'append').mockImplementation(() => {
        throw new Error('append failed');
      });
    }

    expect(() => downloadIcs(stateWith(timedEvent()), 'sandbox.ics', options)).toThrow(
      new RegExp(`${stage} failed`),
    );
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:calendar');
    if (stage === 'append') expect(remove).toHaveBeenCalledOnce();
    expect(document.querySelector('a[download]')).toBeNull();
  });
});

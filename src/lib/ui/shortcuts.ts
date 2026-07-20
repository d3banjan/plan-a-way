export type CalendarHistoryAction = 'undo' | 'redo' | null;

type CalendarHistoryEvent = Pick<
  KeyboardEvent,
  'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'target'
>;

function targetElement(target: EventTarget | null): Element | null {
  if (typeof Element === 'undefined') return null;
  if (target instanceof Element) return target;
  if (typeof Node !== 'undefined' && target instanceof Node) return target.parentElement;
  return null;
}

function isEditableTarget(target: EventTarget | null): boolean {
  const element = targetElement(target);
  if (!element) return false;
  if (element.closest('input, textarea, select')) return true;

  const contentEditable = element.closest('[contenteditable]');
  return contentEditable !== null && contentEditable.getAttribute('contenteditable') !== 'false';
}

export function calendarHistoryAction(event: CalendarHistoryEvent): CalendarHistoryAction {
  if (isEditableTarget(event.target)) return null;
  if (event.key.toLowerCase() !== 'z') return null;
  if (!event.ctrlKey && !event.metaKey) return null;
  return event.shiftKey ? 'redo' : 'undo';
}

export function appSurfaceShortcut(
  event: CalendarHistoryEvent,
): 'evals' | null {
  if (isEditableTarget(event.target)) return null;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  return event.key.toLowerCase() === 'e' ? 'evals' : null;
}

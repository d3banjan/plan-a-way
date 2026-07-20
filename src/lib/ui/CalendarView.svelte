<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import type { CalEvent, ResolvedOp } from '../sandbox/types';
  import EventCard from './EventCard.svelte';
  import { cardReasonsFromOps, cardsForDate, ghostFromOps, toColumns, toHourBands } from './layout';
  import type { CalendarCardItem } from './layout';

  export let events: CalEvent[] = [];
  export let view: 'day' | 'week' = 'day';
  export let anchorDate: string;
  export let ghostOps: ResolvedOp[] | null = null;
  export let editable = false;

  const dispatch = createEventDispatcher<{ move: { id: string; date: string; hour: number } }>();

  let dragOverKey: string | null = null;

  const canDragCard = (item: CalendarCardItem): boolean =>
    editable && item.ghost === null && item.event.kind !== 'note';

  function onCardDragStart(event: DragEvent, id: string): void {
    if (!event.dataTransfer) return;
    event.dataTransfer.setData('text/plain', id);
    event.dataTransfer.effectAllowed = 'move';
  }

  function onCellDragOver(event: DragEvent, cellKey: string): void {
    if (!editable) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    dragOverKey = cellKey;
  }

  function onCellDragLeave(cellKey: string): void {
    if (dragOverKey === cellKey) dragOverKey = null;
  }

  function onCellDrop(event: DragEvent, date: string, hour: number): void {
    if (!editable) return;
    event.preventDefault();
    const id = event.dataTransfer?.getData('text/plain');
    dragOverKey = null;
    if (id) dispatch('move', { id, date, hour });
  }

  const dateLabel = (date: string): { weekday: string; day: string } => {
    const value = new Date(`${date}T00:00:00`);
    return {
      weekday: value.toLocaleDateString('en', { weekday: 'short' }),
      day: value.toLocaleDateString('en', { day: 'numeric' }),
    };
  };

  const bandLabel = (hour: number): string => `${String(hour).padStart(2, '0')}:00`;

  const eventForCard = (item: CalendarCardItem): CalEvent => {
    const reason = reasonsByCardKey[item.key];
    if (!reason) return item.event;
    return {
      ...item.event,
      body: [item.event.body, `Why: ${reason}`].filter(Boolean).join('\n'),
    };
  };

  $: columns = toColumns(events, view, anchorDate);
  $: ghost = ghostOps ? ghostFromOps(ghostOps) : null;
  $: cardsByDate = columns.reduce<Record<string, CalendarCardItem[]>>((byDate, column) => {
    byDate[column.date] = cardsForDate(column.date, events, ghost);
    return byDate;
  }, {});
  $: reasonsByCardKey = cardReasonsFromOps(ghostOps ?? []);
  $: hourBands = toHourBands(columns.map((column) => column.date), cardsByDate);
</script>

<div class="calendar-scroll" aria-label={`${view} calendar view`}>
  <div
    class="elastic-grid {view}"
    style={`--column-count:${columns.length};`}
    role="group"
    aria-label={`${view} hour-band card grid`}
  >
    {#each columns as column (column.date)}
      <div class:active={column.date === anchorDate} class="day-heading">
        <span>{dateLabel(column.date).weekday}</span>
        <strong>{dateLabel(column.date).day}</strong>
      </div>
    {/each}

    {#each hourBands as band (band.hour)}
      {#each columns as column (`${band.hour}-${column.date}`)}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <section
          class:active={column.date === anchorDate}
          class:empty={(band.cardsByDate[column.date] ?? []).length === 0}
          class:drop-target={editable && dragOverKey === `${band.hour}-${column.date}`}
          class="band-cell"
          role="list"
          aria-label={`${column.date}, ${bandLabel(band.hour)} hour band`}
          ondragover={(event) => onCellDragOver(event, `${band.hour}-${column.date}`)}
          ondragleave={() => onCellDragLeave(`${band.hour}-${column.date}`)}
          ondrop={(event) => onCellDrop(event, column.date, band.hour)}
        >
          {#each band.cardsByDate[column.date] ?? [] as item (item.key)}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div
              class:ghost-card={item.ghost !== null}
              class:draggable={canDragCard(item)}
              class="band-card"
              draggable={canDragCard(item)}
              ondragstart={(event) => onCardDragStart(event, item.event.id)}
            >
              <EventCard event={eventForCard(item)} ghost={item.ghost} />
            </div>
          {/each}
        </section>
      {/each}
    {/each}
  </div>
</div>

<style>
  .calendar-scroll {
    height: 100%;
    overflow: auto;
    overscroll-behavior: contain;
    background: var(--bg);
    scrollbar-color: var(--border-strong) transparent;
  }

  .elastic-grid {
    display: grid;
    min-height: 100%;
    grid-template-columns: repeat(var(--column-count, 1), minmax(0, 1fr));
    grid-auto-rows: auto;
    align-content: start;
  }

  .elastic-grid.week {
    min-width: 840px;
  }

  .elastic-grid.day {
    grid-template-columns: minmax(0, 720px);
    justify-content: center;
  }

  .day-heading {
    position: sticky;
    top: 0;
    z-index: 5;
    display: flex;
    min-width: 0;
    align-items: baseline;
    justify-content: center;
    gap: 0.34rem;
    padding: 0.72rem 0.4rem 0.6rem;
    border-right: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
    background: color-mix(in srgb, var(--bg) 94%, transparent);
    color: var(--text-muted);
    backdrop-filter: blur(8px);
    font-size: 0.7rem;
    font-weight: 650;
    letter-spacing: 0.035em;
    text-transform: uppercase;
  }

  .day-heading strong {
    display: inline-grid;
    width: 1.55rem;
    height: 1.55rem;
    place-items: center;
    border-radius: 999px;
    color: var(--text-soft);
    font-size: 0.78rem;
  }

  .day-heading.active {
    color: var(--accent);
  }

  .day-heading.active strong {
    background: var(--accent);
    color: white;
  }

  .band-cell {
    display: flex;
    min-width: 0;
    align-self: stretch;
    flex-direction: column;
    gap: 0.42rem;
    padding: 0.42rem 0.48rem;
    border-top: 1px solid var(--border);
    border-right: 1px solid var(--border);
  }

  .elastic-grid.day .day-heading,
  .elastic-grid.day .band-cell {
    border-left: 1px solid var(--border);
  }

  .band-cell.active {
    background: color-mix(in srgb, var(--accent-soft) 25%, transparent);
  }

  .band-cell.drop-target {
    background: color-mix(in srgb, var(--accent-soft) 55%, transparent);
    box-shadow: inset 0 0 0 2px var(--accent);
  }

  .band-card {
    min-width: 0;
  }

  .band-card.draggable {
    cursor: grab;
  }

  .band-card.draggable:active {
    cursor: grabbing;
  }

  .ghost-card {
    pointer-events: none;
  }

  @media (max-width: 640px) {
    .elastic-grid.week {
      min-width: 770px;
    }

    .elastic-grid.day {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>

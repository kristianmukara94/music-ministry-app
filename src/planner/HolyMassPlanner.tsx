import { useState, type MutableRefObject, type ReactNode } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, FileText, Music, Pencil, Play, Plus, X } from 'lucide-react';
import { MASS_SECTIONS, MASS_SLOTS, additionalIn, filledInSection, indexOfSlot, slotsOfSection, type MassSlot } from '../../shared/mass-slots.js';
import { sectionTitle, slotLabel } from '../../shared/mass-language.js';
import { canStageRow, titleRepeatsSlot } from '../../shared/stage-plan-row.js';
import { MassItemSelect, type PickedItem } from './MassItemSelect';
import { ReadingDisplayControl } from './ReadingDisplayControl';
import { takesDisplay } from '../../shared/reading-display.js';
import { responseChoices } from './slotChoices';
import { PsalmCitation, ReadingTitle } from './PsalmCitation';
import { GospelAcclamationVerse } from './GospelAcclamationVerse';
import { useSlotSuggestions } from './useSlotSuggestions';
import type { DragSource } from './logic';
import type { PlannerT } from './strings';
import type { LiturgicalBlock, PlanItem, ReadingDisplay } from './types';

const COLLAPSED_KEY = 'apcc.holyMassCollapsed';
/** A filled card's action: a 28px rounded square that lights up under the pointer. */
const CARD_ACTION = 'grid size-7 place-items-center rounded-md transition focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none';
/** The sections the operator has closed, remembered between visits. A blocked or damaged store simply starts with every section open. */
function readCollapsed(): LiturgicalBlock[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(COLLAPSED_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((b): b is LiturgicalBlock => MASS_SECTIONS.some((s) => s.block === b)) : [];
  } catch {
    return [];
  }
}

function writeCollapsed(blocks: LiturgicalBlock[]) {
  try {
    window.localStorage.setItem(COLLAPSED_KEY, JSON.stringify(blocks));
  } catch {
    // A full or blocked store only means the choice is not kept.
  }
}

interface Props {
  t: PlannerT;
  lang: 'en' | 'tl' | 'ceb';
  /** The plan's liturgical date: a reading slot offers that day's reading from the Lectionary. */
  date?: string;
  /** The plan's items as shown: a position here is a position in the saved plan. */
  items: PlanItem[];
  onFill: (slotId: string, item: PickedItem) => void;
  onClear: (slotId: string) => void;
  /** A library item or a plan row was dropped on a slot. */
  onDropOnSlot: (slotId: string) => void;
  /** A drop on a section's additional items: the block and the place among its rows. */
  onDropInSection: (block: LiturgicalBlock, slot: number) => void;
  onStage: (index: number) => void;
  /** A filled slot's edit button was pressed to open its picker. */
  onEdit: (index: number) => void;
  /** The row loaded into the Stage / Preview by its ▷ button, marked so the operator can see it. */
  activeIndex: number | null;
  dragRef: MutableRefObject<DragSource | null>;
  /** The drop mark of the additional items, kept by the planner. */
  drop: { block: LiturgicalBlock; slot: number } | null;
  setDrop: (drop: { block: LiturgicalBlock; slot: number } | null) => void;
  /** One additional item's row: the planner draws these as it always has (placeholders, choose, move, play, remove). */
  renderAdditional: (row: PlanItem, rows: PlanItem[], slot: number, block: LiturgicalBlock) => ReactNode;
  /** How the reading row at `index` is shown: the reference only, or its full text (all of it or a range of verses). */
  onDisplay?: (index: number, display: ReadingDisplay) => void;
  /** This Mass leaves the Gloria out (Advent, Lent): its card says so. */
  omitGloria?: boolean;
  /** The song slot the library is filtered for, highlighted. */
  targetSlot?: string | null;
  /** A card's add or change button was pressed: its song slot becomes the library's target, any other slot clears it. */
  onTarget?: (slot: MassSlot) => void;
}

/**
 * The Philippine order of Mass: its slots in the four collapsible parts of the Mass (see shared/mass-slots.js), named in the plan's language
 * (see shared/mass-language.js). Every slot is a named, numbered place: a filled one shows its hymn or item and can be changed, played,
 * cleared or dragged to another slot; an empty one takes a drop from the library or opens the search picker (MassItemSelect) under it. A part
 * said only on Sundays and solemnities, or one a Mass may leave out, says so. Items that fill no slot (notes, announcements, plans from before
 * slots) stay in their part as additional items.
 */
export function HolyMassPlan({ t, lang, date, items, onFill, onClear, onDropOnSlot, onDropInSection, onStage, onEdit, activeIndex, dragRef, drop, setDrop, renderAdditional, onDisplay, omitGloria, targetSlot, onTarget }: Props) {
  const [collapsed, setCollapsed] = useState<LiturgicalBlock[]>(readCollapsed);
  const [picking, setPicking] = useState<string | null>(null);
  const [overSlot, setOverSlot] = useState<string | null>(null);
  // The songs each card offers as chips, filtered to that slot's own song category.
  const suggestions = useSlotSuggestions(MASS_SLOTS);

  const setClosed = (next: LiturgicalBlock[]) => {
    setCollapsed(next);
    writeCollapsed(next);
  };
  const toggle = (block: LiturgicalBlock) => setClosed(collapsed.includes(block) ? collapsed.filter((b) => b !== block) : [...collapsed, block]);
  const allClosed = MASS_SECTIONS.every((s) => collapsed.includes(s.block));
  const filledTotal = MASS_SLOTS.filter((slot) => indexOfSlot(items, slot.id) >= 0).length;
  // An omitted Gloria with nothing in it is not a part left to fill, here or in its section.
  const skipGloria = omitGloria === true && indexOfSlot(items, 'gloria') < 0;

  const slotRow = (slot: MassSlot) => {
    const index = indexOfSlot(items, slot.id);
    const row = index >= 0 ? items[index] : null;
    const open = picking === slot.id;
    const over = overSlot === slot.id;
    const staged = row !== null && index === activeIndex;
    const name = slotLabel(slot, lang);
    const targeted = targetSlot === slot.id;
    const omitted = omitGloria === true && slot.id === 'gloria';
    const addKey = slot.id === 'psalm' ? 'slotAddPsalm' : slot.kind === 'reading' ? 'slotAddReading' : slot.kind === 'song' ? 'slotAddHymn' : 'slotAddItem';
    return (
      <li
        key={slot.id}
        className="relative"
        onDragOver={(e) => {
          if (!dragRef.current) return;
          e.preventDefault();
          setOverSlot(slot.id);
        }}
        onDragLeave={() => setOverSlot((current) => (current === slot.id ? null : current))}
        onDrop={(e) => {
          e.preventDefault();
          setOverSlot(null);
          setPicking(null);
          onDropOnSlot(slot.id);
        }}
      >
        <div
          draggable={row !== null}
          onDragStart={() => {
            if (row) dragRef.current = { kind: 'plan', index };
          }}
          onDragEnd={() => {
            dragRef.current = null;
            setOverSlot(null);
          }}
          data-slot={slot.id}
          data-filled={row !== null || undefined}
          data-staged={staged || undefined}
          data-target={targeted || undefined}
          aria-current={staged ? 'true' : undefined}
          className={`group flex items-center gap-3 rounded-lg border px-3 py-2 transition ${
            over ? 'border-accent bg-accent/10' : targeted ? 'border-accent bg-accent/10 ring-2 ring-accent/60' : staged ? 'border-accent bg-accent/10 ring-1 ring-accent' : row ? (row.stale ? 'border-danger/40 bg-danger/5' : 'border-line bg-panel-2 hover:border-fg/25') : 'border-dashed border-fg/20 hover:border-fg/40'
          }`}
        >
          <span
            aria-hidden
            className={`grid size-8 shrink-0 place-items-center rounded-full font-mono text-xs font-bold ${row && !omitted ? 'bg-accent text-on-accent' : 'bg-panel-2 text-muted'}`}
          >
            {slot.position}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold tracking-wider text-accent uppercase">
                <span className="sr-only">{t('sectionProgress', { done: slot.position, total: MASS_SLOTS.length })} </span>
                {name}
              </span>
              {slot.sundayOnly && !omitted && (
                <span className="rounded-full border border-fg/15 px-1.5 text-[10px] font-semibold text-muted">{t('slotSundayOnly')}</span>
              )}
              {slot.optional && (
                <span className="rounded-full border border-fg/15 px-1.5 text-[10px] font-semibold text-muted">{t('slotOptional')}</span>
              )}
              {omitted && (
                <span data-gloria-omitted className="rounded-full border border-warn/50 bg-warn/15 px-1.5 text-[10px] font-bold text-warn uppercase">{t('gloriaOmitted')}</span>
              )}
              {row?.stale && <AlertTriangle size={13} className="text-danger" aria-label={t('stale')} />}
            </div>
            {slot.id === 'gospel-acclamation' && date && <GospelAcclamationVerse date={date} lang={lang} />}
            {row ? (
              <>
                <div className="flex min-w-0 items-center gap-2">
                  {/* A reading from the Lectionary says which one it is. */}
                  {!row.stale && row.module === 'lectionary' ? (
                    <ReadingTitle
                      sourceId={row.sourceId}
                      label={row.label}
                      repeats={titleRepeatsSlot(row.label, [name, slot.name, row.sourceId.split('|')[1]])}
                      psalm={slot.id === 'psalm'}
                    />
                  ) : (
                    <span className={`min-w-0 truncate text-sm font-semibold ${row.stale ? 'text-faint line-through' : 'text-fg'}`}>{row.label}</span>
                  )}
                  {row.stale && <span className="shrink-0 text-[11px] text-danger">{row.deleted ? t('deletedHymnStatus') : t('stale')}</span>}
                </div>
                {/* A First Reading, psalm, Second Reading or Gospel from the Lectionary: its reference only, or Show Full Text with a verse range. */}
                {onDisplay && !row.stale && row.module === 'lectionary' && takesDisplay(row.sourceId.split('|')[1] ?? '') && (
                  <ReadingDisplayControl t={t} sourceId={row.sourceId} name={name} display={row.display} onChange={(display) => onDisplay(index, display)} />
                )}
              </>
            ) : (
              over ? (
                <span className="block truncate text-xs text-accent">{t('slotDropWillReplace')}</span>
              ) : (
                <div className={`mt-1 flex flex-wrap gap-1.5 ${omitted ? 'opacity-50' : ''}`} role="group" aria-label={t('quickSelect', { slot: name })}>
                  {[...responseChoices(slot, lang, date).map((c) => ({ ...c, icon: 'text' as const })), ...(suggestions[slot.id] ?? []).map((c) => ({ ...c, icon: 'song' as const }))]
                    // An omitted Gloria offers no Mass Order text, so it cannot be projected by accident. Its hymns stay.
                    .filter((c) => !(omitted && c.module === 'mass_order'))
                    .map((choice) => (
                    <button
                      key={`${choice.module}-${choice.sourceId}`}
                      type="button"
                      onClick={() => onFill(slot.id, choice)}
                      title={choice.label}
                      aria-label={t('quickAdd', { item: choice.label, slot: name })}
                      className={`inline-flex h-7 ${slot.id === 'psalm' && choice.module === 'lectionary' ? 'max-w-full' : 'max-w-[min(14rem,100%)]'} items-center gap-1.5 rounded-full border border-fg/20 bg-panel px-2.5 text-xs font-semibold text-fg/85 transition hover:border-accent hover:bg-accent/10 hover:text-accent focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none`}
                    >
                      {choice.icon === 'song' ? <Music size={12} className="shrink-0 text-ok" aria-hidden /> : <FileText size={12} className="shrink-0 text-muted" aria-hidden />}
                      <span className="truncate">{choice.label}</span>
                      {slot.id === 'psalm' && choice.module === 'lectionary' && <PsalmCitation sourceId={choice.sourceId} />}
                    </button>
                  ))}
                </div>
              )
            )}
          </div>

          {row ? (
            <div className="flex shrink-0 items-center gap-0.5 opacity-60 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
              <button
                type="button"
                onClick={() => {
                  setPicking(open ? null : slot.id);
                  if (!open) onEdit(index);
                  if (!open) onTarget?.(slot);
                }}
                aria-label={t('slotChangeLabel', { slot: name })}
                aria-expanded={open}
                title={t('slotChangeLabel', { slot: name })}
                className={`${CARD_ACTION} text-muted hover:bg-fg/10 hover:text-accent`}
              >
                <Pencil size={13} aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => onStage(index)}
                disabled={!canStageRow(row)}
                aria-label={t('stage')}
                aria-pressed={staged}
                title={t('stage')}
                className={`${CARD_ACTION} disabled:pointer-events-none disabled:opacity-30 ${staged ? 'bg-accent text-on-accent' : 'text-muted hover:bg-fg/10 hover:text-accent'}`}
              >
                <Play size={13} aria-hidden />
              </button>
              <span aria-hidden className="mx-1 h-4 w-px bg-line-strong" />
              <button
                type="button"
                onClick={() => onClear(slot.id)}
                aria-label={t('slotClear', { slot: name })}
                title={t('slotClear', { slot: name })}
                className={`${CARD_ACTION} text-muted hover:bg-danger/10 hover:text-danger`}
              >
                <X size={14} aria-hidden />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setPicking(open ? null : slot.id);
                if (!open) onTarget?.(slot);
              }}
              aria-expanded={open}
              aria-label={`${t(addKey)}: ${name}`}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-fg/20 bg-panel px-3 text-[11px] font-bold tracking-wide text-fg/85 uppercase transition hover:border-accent hover:text-accent"
            >
              <Plus size={13} aria-hidden />
              {t(addKey).replace(/^\+\s*/, '')}
            </button>
          )}
        </div>
        {open && (
          <MassItemSelect
            slot={slot}
            date={date}
            lang={lang}
            t={t}
            onClose={() => setPicking(null)}
            onPick={(item) => {
              setPicking(null);
              onFill(slot.id, item);
            }}
          />
        )}
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <p role="status" className="text-xs text-muted">
          <span className="font-mono font-bold text-accent tabular-nums">{filledTotal}</span> / {MASS_SLOTS.length - (skipGloria ? 1 : 0)}
        </p>
        <button
          type="button"
          onClick={() => setClosed(allClosed ? [] : MASS_SECTIONS.map((s) => s.block))}
          className="inline-flex h-9 items-center gap-1.5 rounded-md border border-fg/15 px-2.5 text-[11px] font-bold tracking-wide text-fg/80 uppercase transition hover:border-accent hover:text-accent"
        >
          {allClosed ? <ChevronsUpDown size={13} aria-hidden /> : <ChevronsDownUp size={13} aria-hidden />}
          {allClosed ? t('sectionsExpandAll') : t('sectionsCollapseAll')}
        </button>
      </div>

      {MASS_SECTIONS.map((section) => {
        const closed = collapsed.includes(section.block);
        const counted = filledInSection(items, section.id);
        const { filled } = counted;
        const total = counted.total - (skipGloria && slotsOfSection(section.id).some((s) => s.id === 'gloria') ? 1 : 0);
        // A part's additional items, block by block (the Liturgy of the Eucharist holds the Communion Rite's block too).
        const extras = section.blocks.map((block) => ({ block, rows: additionalIn(items, block).map((i) => items[i]) }));
        const anyExtra = extras.some((e) => e.rows.length > 0);
        // A drop at the end of a part goes after all the rows of its last block, the slots' items included.
        const endBlock = section.blocks[section.blocks.length - 1];
        const blockCount = items.filter((it) => it.block === endBlock).length;
        const dropHere = drop !== null && section.blocks.includes(drop.block);
        const name = sectionTitle(section, lang);
        const panelId = `holy-mass-${section.block}`;
        return (
          <section key={section.id} aria-labelledby={`${panelId}-title`} className="rounded-[10px] border border-line bg-panel p-4">
            <h2 id={`${panelId}-title`} className="flex">
              <button
                type="button"
                aria-expanded={!closed}
                aria-controls={panelId}
                aria-label={t(closed ? 'sectionExpand' : 'sectionCollapse', { name })}
                onClick={() => toggle(section.block)}
                className="flex w-full items-center gap-2 rounded-md text-left focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
              >
                {closed ? <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden /> : <ChevronDown size={18} className="shrink-0 text-muted" aria-hidden />}
                <span className="text-lg font-bold tracking-tight text-fg uppercase">
                  {section.number}. {name}
                </span>
                <span
                  className={`ml-auto rounded-full border px-2 py-px font-mono text-[11px] font-bold tabular-nums ${
                    filled === total ? 'border-ok/50 bg-ok/10 text-ok' : 'border-fg/15 bg-fg/10 text-fg/70'
                  }`}
                >
                  {t('sectionProgress', { done: filled, total })}
                </span>
              </button>
            </h2>

            {!closed && (
              <div id={panelId} className="mt-3 flex flex-col gap-2">
                <ol className="flex flex-col gap-2">{slotsOfSection(section.id).map(slotRow)}</ol>

                {(anyExtra || dropHere) && (
                  <div className="mt-1 border-t border-line pt-2">
                    <p className="px-1 text-[11px] font-semibold tracking-wider text-muted uppercase">{t('additionalItems')}</p>
                    <ol className="flex flex-col">
                      {extras.flatMap(({ block, rows }) => rows.map((row, slot) => renderAdditional(row, rows, slot, block)))}
                    </ol>
                  </div>
                )}

                <div
                  onDragOver={(e) => {
                    if (!dragRef.current) return;
                    e.preventDefault();
                    setDrop({ block: endBlock, slot: blockCount });
                  }}
                  onDragLeave={() => dropHere && setDrop(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    onDropInSection(endBlock, blockCount);
                  }}
                  className={`grid place-items-center rounded-md border border-dashed text-[11px] transition ${
                    dropHere ? 'min-h-10 border-accent bg-accent/5 text-accent' : 'min-h-2 border-transparent text-transparent'
                  }`}
                >
                  {dropHere ? t('additionalDrop') : null}
                </div>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

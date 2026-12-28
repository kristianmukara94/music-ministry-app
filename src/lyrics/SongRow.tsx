import { memo, type MouseEvent } from 'react';
import { Check, Guitar, Loader2, Music, Pencil, Plus, Trash2, Zap } from 'lucide-react';
import { useLyT } from './strings';
import type { HymnSummary } from './types';

/**
 * What a song row in the library can do. The library hands every row the same object on every render, so a row redraws only when its own
 * song or state changes: not on each letter typed in the search box, and not on each slide change while a song is live.
 */
export interface SongRowActions {
  dragStart: (hymnId: number) => void;
  dragEnd: () => void;
  open: (hymnId: number) => void;
  add: (hymnId: number) => void;
  togglePick: (hymnId: number) => void;
  edit: (summary: HymnSummary) => void;
  /** Opens the song in the Chord Editor. */
  chords: (hymnId: number) => void;
  remove: (summary: HymnSummary) => void;
  goLiveNow: (summary: HymnSummary, force: boolean) => void;
}

export interface SongRowNotice {
  hymnId: number;
  text: string;
  tone: 'warn' | 'danger';
}

/**
 * The songbook-number badge's text: "#195" for a bare number, the code as written otherwise ("Hymnal 42"). Null when there is none, so the
 * badge is left out. The web Songs page uses the same rule (web/js/song-list.js hymnalBadge).
 */
export function hymnalBadge(code: string | null | undefined): string | null {
  const text = typeof code === 'string' ? code.trim() : '';
  if (!text) return null;
  return /^\d/.test(text) ? `#${text}` : text;
}

/** A click on the row itself, not on one of its buttons or its checkbox. */
const onRowItself = (e: MouseEvent) => !(e.target as HTMLElement).closest('button, input');

export const SongRow = memo(function SongRow({
  hymn: h,
  live,
  highlighted,
  picked,
  inSetlist,
  setlistOpen,
  armed,
  pending,
  goNowBusy,
  notice,
  actions,
}: {
  hymn: HymnSummary;
  /** The song is on the projector now. */
  live: boolean;
  /** The song is open in the editor pane. */
  highlighted: boolean;
  picked: boolean;
  inSetlist: boolean;
  /** A setlist is open, so + ADD and a double-click can add to it. */
  setlistOpen: boolean;
  /** GO LIVE NOW asked to be pressed again to confirm. */
  armed: boolean;
  /** This row's GO LIVE NOW is on its way. */
  pending: boolean;
  /** Another row's GO LIVE NOW is on its way. */
  goNowBusy: boolean;
  notice: SongRowNotice | null;
  actions: SongRowActions;
}) {
  const t = useLyT();
  const badge = hymnalBadge(h.hymnalCode);
  return (
    <li
      draggable
      onDragStart={() => actions.dragStart(h.id)}
      onDragEnd={() => actions.dragEnd()}
      onClick={(e) => onRowItself(e) && actions.open(h.id)}
      onDoubleClick={(e) => setlistOpen && onRowItself(e) && actions.add(h.id)}
      title={setlistOpen ? t('dblAddHint') : undefined}
      className={`group rounded-lg border p-2.5 transition ${
        live ? 'border-danger/60 bg-danger/10 ring-1 ring-danger/40' : highlighted || picked ? 'border-accent bg-accent/10' : 'border-line bg-panel-2/60 hover:border-fg/20 hover:bg-panel-2'
      }`}
    >
      <div className="flex items-start gap-2">
      <input
        type="checkbox"
        checked={picked}
        onChange={() => actions.togglePick(h.id)}
        aria-label={t('batchPick', { title: h.title })}
        title={t('batchPick', { title: h.title })}
        className="mt-1 shrink-0"
      />
      <Music size={14} className="mt-1 shrink-0 cursor-grab text-faint" aria-hidden />
      <div className="min-w-0 flex-1">
        {/* The title has the row to itself and may take two lines: beside the buttons, a narrow column cut two songs of one name to the same
            few letters. */}
        <div className="flex items-start gap-1.5">
          <span title={h.title} className="line-clamp-2 min-w-0 text-sm font-bold break-words text-fg">{h.title}</span>
          {badge && (
            <span
              title={t('hymnalCodeBadge', { code: h.hymnalCode?.trim() ?? '' })}
              aria-label={t('hymnalCodeBadge', { code: h.hymnalCode?.trim() ?? '' })}
              className="mt-px shrink-0 rounded border border-fg/20 px-1 py-px font-mono text-[10px] font-bold text-fg/80 tabular-nums"
            >
              {badge}
            </span>
          )}
          {inSetlist && <Check size={13} className="mt-0.5 shrink-0 text-ok" aria-label={t('inSetlist')} />}
          {live && <span aria-label={t('live')} title={t('live')} className="mt-1.5 size-2 shrink-0 animate-pulse rounded-full bg-danger" />}
        </div>
        {h.composer && <div className="truncate text-[11px] text-muted">{h.composer}</div>}
        <div className="mt-1 flex items-end gap-1">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted">
            {h.musicalKey && <span className="font-mono font-bold text-accent">{t('keyMeta', { key: h.musicalKey })}</span>}
            <span>{t(`lang_${h.language}`)}</span>
            {/* Every category the song is filed under, so a song in several shows each of them. */}
            {(h.categories?.length ? h.categories : [h.songCategory || t(`cat_${h.category}`)]).map((name) => (
              <span key={name} className="rounded border border-fg/15 bg-fg/[0.06] px-1.5 py-px text-[10px] font-semibold text-fg/80">
                {name}
              </span>
            ))}
            <span className="tabular-nums">{t('stanzaCount', { n: h.stanzaCount })}</span>
          </div>
          <div className="-my-2 -mr-1.5 ml-auto flex shrink-0 items-center">
            <button
              type="button"
              onClick={() => actions.chords(h.id)}
              aria-label={t('ceOpen', { title: h.title })}
              title={t('ceTitle')}
              className="grid size-9 place-items-center rounded text-fg/75 hover:bg-canvas hover:text-accent"
            >
              <Guitar size={14} aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => actions.edit(h)}
              aria-label={`${t('editHymnAction')}: ${h.title}`}
              title={t('editHymnAction')}
              className="grid size-9 place-items-center rounded text-fg/75 hover:bg-canvas hover:text-accent"
            >
              <Pencil size={14} aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => actions.remove(h)}
              aria-label={`${t('deleteHymnAction')}: ${h.title}`}
              title={t('deleteHymnAction')}
              className="grid size-9 place-items-center rounded text-fg/75 hover:bg-canvas hover:text-danger"
            >
              <Trash2 size={13} aria-hidden />
            </button>
          </div>
        </div>
      </div>
      </div>
      {/* The action pair: + ADD puts the song at the end of the open setlist; GO LIVE NOW projects it at once, no setlist needed. */}
      <div className="mt-2 flex items-center gap-2 pl-[22px]">
        <button
          type="button"
          onClick={() => actions.add(h.id)}
          disabled={!setlistOpen}
          aria-label={`${t('addToSetlist')}: ${h.title}`}
          title={t('addToSetlist')}
          className="flex h-9 shrink-0 items-center gap-1 rounded-md border border-fg/20 bg-panel px-3 text-[11px] font-bold tracking-wider text-fg/85 uppercase transition hover:border-accent hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-35"
        >
          <Plus size={13} strokeWidth={2.5} aria-hidden /> {t('addShort')}
        </button>
        <button
          type="button"
          onClick={(e) => actions.goLiveNow(h, e.shiftKey)}
          disabled={goNowBusy}
          aria-busy={pending}
          aria-label={`${armed ? t('goLiveNowConfirm') : t('goLiveNow')}: ${h.title}`}
          title={armed ? t('goLiveNowConfirmHint') : t('goLiveNowHint')}
          data-go-live-now
          className={`flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-md border px-3 text-[11px] font-extrabold tracking-wider whitespace-nowrap uppercase shadow-md transition-all focus-visible:ring-2 focus-visible:ring-danger focus-visible:ring-offset-1 focus-visible:ring-offset-canvas focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40 ${
            armed ? 'animate-pulse border-warn bg-warn text-black' : 'border-danger/60 bg-crimson/95 text-white hover:bg-crimson hover:brightness-125 active:scale-[0.98]'
          }`}
        >
          {pending ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Zap size={13} fill="currentColor" aria-hidden />}
          <span className="truncate">{armed ? t('goLiveNowConfirm') : t('goLiveNow')}</span>
        </button>
      </div>
      {notice && (
        <p role="status" className={`mt-2 pl-[22px] text-[11px] font-semibold ${notice.tone === 'danger' ? 'text-danger' : 'text-warn'}`}>
          {notice.text}
        </p>
      )}
    </li>
  );
});

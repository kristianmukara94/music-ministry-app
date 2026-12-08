import { useMemo, useState } from 'react';
import { Check, Pencil, Play, Plus, Save, Zap } from 'lucide-react';
import { applyAllReadings, goLiveReading, resolveReadings, type ResolvedReading } from '../services/lectionaryService';
import { SLOT_KEY, useLectT, type LectT } from './strings';
import type { LectionaryDay, ReadingType } from './types';
import { hasResponse, PSALM } from '../../shared/daily-readings.js';
import { refrainLine } from '../../shared/psalm-slides.js';
import { lectionarySlides, useSlideFontReady } from './pages';
import { useRefrainMode } from './refrainMode';
import { expandReference, stripResponseMark } from '../../shared/reading-display.js';
import { LECT_LANGS, lectT } from '../../shared/lectionary-i18n.js';
import type { ResolvedScripture } from '../services/citationResolver';
import { confirmDialog } from '../components/AppDialog';

/** The reader's endings in every language. Text fetched from the Bible already ends with one, so the card does not show it twice. */
const ENDINGS = new Set(LECT_LANGS.flatMap((lang) => [lectT(lang, 'endingWord'), lectT(lang, 'endingGospel')]));
const endsWithEnding = (slides: string[]) => ENDINGS.has(slides.at(-1)?.trim().split('\n').at(-1)?.trim() ?? '');

const ICON: Record<ReadingType, string> = {
  'First Reading': '📖',
  'Responsorial Psalm': '🎵',
  'Second Reading': '📖',
  'Gospel Acclamation': '🎺',
  Gospel: '✝️',
  'Prayer of the Faithful': '🤲',
};

const CARD = 'rounded-[10px] border border-line bg-panel';
const button =
  'flex h-9 items-center gap-2 rounded-md border border-fg/15 bg-panel-2 px-3 text-xs font-semibold tracking-wide text-fg/85 uppercase transition hover:bg-fg/10 hover:text-fg disabled:cursor-not-allowed disabled:opacity-40';
const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));
/** The slides a card lists before "Show all". */
const CARD_SLIDES = 3;

type Message = { tone: 'ok' | 'error'; text: string } | null;

/** A button's work: one at a time, its result or its failure said under it. */
function useRun() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const run = async (work: () => Promise<string | null>) => {
    setBusy(true);
    setMessage(null);
    try {
      const text = await work();
      if (text) setMessage({ tone: 'ok', text });
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };
  return { busy, message, run };
}

function MessageLine({ message }: { message: Message }) {
  if (!message) return null;
  return (
    <div
      role={message.tone === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-2 rounded-lg border px-4 py-2 text-sm ${message.tone === 'error' ? 'border-danger/50 bg-danger/10 text-danger' : 'border-ok/50 bg-ok/10 text-ok'}`}
    >
      {message.tone === 'ok' && <Check size={16} className="mt-0.5 shrink-0" aria-hidden />}
      {message.text}
    </div>
  );
}

interface ApplyAllProps {
  date: string;
  /** The date as the operator reads it, for messages. */
  dateLabel: string;
  day: LectionaryDay | null;
  /** Bible text fetched for parts with nothing saved, which Apply All saves first. */
  drafts: Partial<Record<ReadingType, ResolvedScripture>>;
  onSaveDrafts: () => Promise<void>;
  /** The parts drafted from the Bible that Save All would save. */
  unsaved: ReadingType[];
}

/** ⚡ Apply All, in the page header: puts every reading for the date into its Holy Mass plan. */
export function ApplyAllReadings({ date, dateLabel, day, drafts, onSaveDrafts, unsaved }: ApplyAllProps) {
  const t = useLectT();
  const name = (type: string) => t(SLOT_KEY[type as ReadingType] ?? type);
  const { busy, message, run } = useRun();
  const readings = day && day.date === date ? resolveReadings(day).readings : [];
  const ready = readings.filter((r) => r.saved || drafts[r.readingType]).length;

  const applyAll = () =>
    run(async () => {
      await onSaveDrafts();
      const out = await applyAllReadings(date, (labels) => confirmDialog(t('applyAllReplace', { parts: labels.join(', ') })));
      if (out.status === 'noPlan') throw new Error(t('applyAllNoPlan', { date: dateLabel }));
      return [
        t('applyAllDone', { plan: out.planName, parts: out.placed.map(name).join(', ') }),
        out.kept.length > 0 && t('applyAllKept', { parts: out.kept.join(', ') }),
        out.missing.length > 0 && t('applyAllMissing', { parts: out.missing.map(name).join(', ') }),
      ].filter(Boolean).join(' ');
    });

  const saveAll = () =>
    run(async () => {
      const parts = unsaved.map(name).join(', ');
      await onSaveDrafts();
      return t('saveAllDone', { parts });
    });

  return (
    <div className="ml-auto flex max-w-3xl flex-col items-end gap-2">
      <div className="flex flex-wrap justify-end gap-2">
        {unsaved.length > 0 && (
          <button type="button" onClick={() => void saveAll()} disabled={busy} title={t('saveAllTip')} className={`${button} !h-10`}>
            <Save size={14} aria-hidden /> {t('saveAll', { n: unsaved.length })}
          </button>
        )}
        <button
          type="button"
          onClick={() => void applyAll()}
          disabled={busy || ready === 0}
          title={ready === 0 ? t('applyAllNothing', { date: dateLabel }) : t('applyAllTip')}
          className="flex h-10 items-center gap-2 rounded-md border border-accent bg-accent px-5 text-xs font-extrabold tracking-wider text-on-accent uppercase shadow-md transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Zap size={14} fill="currentColor" aria-hidden /> {t('applyAll')}
        </button>
      </div>
      <MessageLine message={message} />
    </div>
  );
}

interface Props {
  date: string;
  /** The date as the operator reads it, for messages. */
  dateLabel: string;
  /** The day as loaded for `date`. Cards show what is saved, not what is being typed in the editor. */
  day: LectionaryDay | null;
  /** The part with unsaved edits in the editor, which its card says. */
  unsavedSlot: ReadingType | null;
  onEdit: (readingType: ReadingType) => void;
  /** The psalm refrain as typed in the editor and not saved yet, which its card shows at once. Null when there is no such edit. */
  draftResponse?: string | null;
  /** The editor's text while it has unsaved edits. A From Bible card in the editor shows it, so both count the same slides. */
  draftText?: string | null;
  /** Bible text fetched for parts with a citation and nothing saved. Shown on their cards. */
  drafts?: Partial<Record<ReadingType, ResolvedScripture>>;
  /** The translation the drafts come from, for their cards. */
  draftSource?: string;
}

/**
 * The day's six parts as cards: each reading's text slide by slide with its ending, the psalm and prayers with their response pinned above,
 * and a way to edit each one or take it live.
 */
export function FullReadings({ date, dateLabel, day, unsavedSlot, onEdit, drafts = {}, draftSource = '', draftResponse = null, draftText = null }: Props) {
  const t = useLectT();
  const resolved = useMemo(() => (day && day.date === date ? resolveReadings(day) : null), [day, date]);
  const { busy, message, run } = useRun();

  const goLive = (reading: ResolvedReading) =>
    run(async () => {
      if (!(await goLiveReading(date, reading.readingType))) throw new Error(t('notSavedYet'));
      return null;
    });

  return (
    <section aria-labelledby="full-readings" className={`${CARD} flex flex-col gap-4 p-5`}>
      <div className="border-b border-line pb-3">
        <h2 id="full-readings" className="text-2xl font-bold tracking-tight text-fg">{t('fullReadingsHeading')}</h2>
        <p className="mt-0.5 text-sm text-fg/70">{t('fullReadingsHint', { date: dateLabel })}</p>
      </div>

      <MessageLine message={message} />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {resolved?.readings.map((reading) => (
          <ReadingCard
            // A new date starts every card folded again.
            key={`${date}|${reading.readingType}`}
            reading={reading}
            draft={reading.saved ? undefined : drafts[reading.readingType]}
            draftSource={draftSource}
            draftResponse={reading.readingType === PSALM ? draftResponse : null}
            draftText={unsavedSlot === reading.readingType ? draftText : null}
            t={t}
            busy={busy}
            unsaved={unsavedSlot === reading.readingType}
            onEdit={() => onEdit(reading.readingType)}
            onGoLive={() => void goLive(reading)}
          />
        ))}
      </div>
    </section>
  );
}

function ReadingCard({ reading, draft, draftSource, draftResponse, draftText, t, busy, unsaved, onEdit, onGoLive }: {
  reading: ResolvedReading;
  draft?: ResolvedScripture;
  draftSource: string;
  draftResponse: string | null;
  draftText: string | null;
  t: LectT;
  busy: boolean;
  unsaved: boolean;
  onEdit: () => void;
  onGoLive: () => void;
}) {
  const { readingType, citation, congregationResponse, saved, ending } = reading;
  const shown = saved || Boolean(draft);
  const response = hasResponse(readingType) ? stripResponseMark(draftResponse ?? congregationResponse) : '';
  const refrain = useRefrainMode();
  // A saved card keeps showing what is saved, which is what its Go Live plays.
  const text = draft ? (draftText ?? draft.text) : reading.rawText;
  const fontReady = useSlideFontReady();
  const slides = useMemo(
    () => lectionarySlides(readingType, text, response, refrain).slides.map((s) => (s.refrain ? refrainLine(s.text) : s.text)),
    [readingType, text, response, refrain, fontReady],
  );
  const [expanded, setExpanded] = useState(false);
  const folded = !expanded && slides.length > CARD_SLIDES;
  return (
    <article aria-label={t(SLOT_KEY[readingType])} className={`flex min-w-0 flex-col gap-3 rounded-lg border p-4 ${saved ? 'border-line bg-fg/[0.03]' : draft ? 'border-dashed border-accent/40 bg-accent/[0.03]' : 'border-dashed border-fg/20'}`}>
      <header className="flex flex-wrap items-center gap-2">
        <span aria-hidden className="text-lg leading-none">{ICON[readingType]}</span>
        <h3 className="text-base font-bold text-fg">{t(SLOT_KEY[readingType])}</h3>
        {(citation || draft?.citation) && <span className="truncate text-sm text-fg/70">{expandReference(citation || draft?.citation)}</span>}
        <span className="ml-auto flex items-center gap-2">
          {draft && !unsaved && <span className="rounded-full border border-accent/60 bg-accent/15 px-2 py-0.5 text-[10px] font-bold text-accent">{t('fromBible')}</span>}
          {unsaved && <span className="rounded-full border border-warn/60 bg-warn/15 px-2 py-0.5 text-[10px] font-bold text-warn">{t('editorAhead')}</span>}
          {slides.length > 0 && (
            <span className="font-mono text-xs text-muted tabular-nums">{slides.length === 1 ? t('slideOne') : t('slideMany', { n: slides.length })}</span>
          )}
        </span>
      </header>

      {/* Above the text, and there even with none saved: a psalm can have its response alone. normal-case keeps it as typed. */}
      {response && <p className="rounded-md border border-accent/30 bg-accent/10 px-3 py-2 text-sm font-semibold text-accent normal-case">R. {response}</p>}

      {readingType === 'Responsorial Psalm' && !response && <p className="text-xs font-semibold text-warn">{t('noResponseSaved')}</p>}

      {shown ? (
        <>
          {draft && <p className="text-xs text-accent">{t('fromBibleCard', { translation: draftSource })}</p>}
          {/* The text as it plays: one block per slide, numbered like Mass Live's jump chips. */}
          <ol className="flex flex-col gap-2">
            {(folded ? slides.slice(0, CARD_SLIDES) : slides).map((slide, i) => (
              <li key={i} className="flex gap-2.5">
                <span className="mt-0.5 h-fit shrink-0 rounded border border-fg/15 bg-panel-2 px-1.5 font-mono text-[10px] font-bold text-muted tabular-nums">{i + 1}</span>
                <p className="font-serif text-[15px] leading-relaxed whitespace-pre-line text-fg/90">{slide}</p>
              </li>
            ))}
          </ol>
          {!folded && ending && !endsWithEnding(slides) && <p className="text-sm font-semibold text-fg/75 italic">{t(ending === 'gospel' ? 'endingGospel' : 'endingWord')}</p>}
        </>
      ) : (
        <p className="text-sm text-faint">{readingType === 'Second Reading' ? `${t('optional')}. ` : ''}{t('notSavedYet')}</p>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-line pt-3">
        <button type="button" onClick={onEdit} className={button}>
          {slides.length === 0 ? <Plus size={14} aria-hidden /> : <Pencil size={14} aria-hidden />} {slides.length === 0 ? t('addText') : t('editPart')}
        </button>
        {shown && slides.length > CARD_SLIDES && (
          <button type="button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} className="rounded text-xs font-semibold text-accent underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none">
            {expanded ? t('showFewer') : t('showAllSlides', { n: slides.length })}
          </button>
        )}
        {slides.length > 0 && (
          <button
            type="button"
            onClick={onGoLive}
            // A draft has slides here but is not in the Lectionary yet, and Go Live plays only what is saved.
            disabled={busy || !saved || reading.slides.length === 0}
            title={t(!saved || reading.slides.length === 0 ? 'goLiveNeedsSaved' : 'goLiveNowTip')}
            className="ml-auto flex h-9 items-center gap-2 rounded-md border border-ok bg-ok px-3 text-xs font-extrabold tracking-wider text-canvas uppercase transition hover:brightness-110 disabled:cursor-not-allowed disabled:border-line disabled:bg-panel-2 disabled:text-muted disabled:hover:brightness-100"
          >
            <Play size={14} fill="currentColor" aria-hidden /> {t('goLiveNow')}
          </button>
        )}
      </div>
    </article>
  );
}

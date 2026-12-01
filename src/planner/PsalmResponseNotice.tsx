// The Responsorial Psalm's response, under its row in the planner: the one the card projects, with Edit to override or localize it, or a
// warning and a field when there is none (the card then shows the reference alone). Saved to the day's Lectionary entry. The app ships no
// response texts, so a psalm the parish has never given one has none. Typing, saving and cancelling show in the Live preview when it is open
// or the psalm is already staged; nothing here opens it.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, Pencil } from 'lucide-react';
import { bridge } from '../live/bridge';
import { psalmResponseOf, stripResponseMark, type ReadingDisplay } from '../../shared/reading-display.js';
import { notifyLectionaryChanged, ordoDay } from '../services/lectionaryService';
import { useUi } from '../state/ui';
import { previewPsalmResponse, syncPsalmDraft } from './routing';
import type { ReadingType, SaveReadingInput } from '../lectionary/types';
import type { PlannerT } from './strings';

interface Props {
  t: PlannerT;
  date: string;
  readingType: string;
  /** The row's display choice, so the previewed card wears its background. */
  display?: ReadingDisplay;
  disabled?: boolean;
}

interface Entry {
  /** What saving a response keeps beside it. */
  save: Omit<SaveReadingInput, 'congregationResponse'>;
  /** The response the card shows now, or ''. */
  response: string;
}

export function PsalmResponseNotice({ t, date, readingType, display, disabled = false }: Props) {
  const revision = useUi((s) => s.lectionaryRevision);
  const [entry, setEntry] = useState<Entry | null>(null);
  /** The text being typed, or null while nothing is. */
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void bridge.lectionary
      .getDay(date)
      .then((day) => {
        if (cancelled) return;
        const row = day.readings.find((r) => r.readingType === readingType);
        if (!row) return setEntry(null);
        const ordo = ordoDay(date);
        setEntry({
          save: {
            date,
            readingType: readingType as ReadingType,
            seasonInfo: day.seasonInfo || ordo.name,
            citation: row.citation || ordo.citations['Responsorial Psalm'] || '',
            rawText: row.rawText,
            style: row.style,
          },
          response: psalmResponseOf({ response: row.congregationResponse, rawText: row.rawText }),
        });
      })
      .catch(() => !cancelled && setEntry(null));
    return () => {
      cancelled = true;
    };
  }, [date, readingType, revision]);

  // The saved response to put back in the preview if the editor goes away with an unsaved draft in it.
  const unsaved = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (unsaved.current !== null) void previewPsalmResponse(date, readingType, unsaved.current);
      unsaved.current = null;
    },
    [date, readingType],
  );

  if (!entry) return null;
  const missing = !entry.response;

  const type = (text: string) => {
    setDraft(text);
    unsaved.current = entry.response;
    void syncPsalmDraft(date, readingType, text, display);
  };

  const cancel = () => {
    setDraft(null);
    setError(null);
    unsaved.current = null;
    void previewPsalmResponse(date, readingType, entry.response);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const response = stripResponseMark(draft ?? '');
    if (!response || busy) return;
    setBusy(true);
    setError(null);
    try {
      await bridge.lectionary.saveReading({ ...entry.save, congregationResponse: response });
      setEntry({ ...entry, response });
      setDraft(null);
      unsaved.current = null;
      notifyLectionaryChanged();
      await previewPsalmResponse(date, readingType, response, { display, reload: true });
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err));
    } finally {
      setBusy(false);
    }
  };

  const small = 'h-7 rounded-md border px-2.5 text-[11px] font-bold disabled:opacity-40';

  if (!missing && draft === null) {
    return (
      // normal-case: the response reads as it was typed, whatever the Planner's text case.
      <div className="psalm-response-callout flex w-full min-w-0 items-center gap-2 normal-case">
        <span className="line-clamp-2 min-w-0 flex-1 text-xs break-words text-fg">
          <span className="psalm-response-mark font-bold">R.</span> {entry.response}
        </span>
        <button
          type="button"
          onClick={() => setDraft(entry.response)}
          disabled={disabled}
          className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-muted transition hover:bg-fg/10 hover:text-fg focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-40"
        >
          <Pencil size={11} aria-hidden />
          {t('psalmResponseEdit')}
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={(e) => void save(e)} className="flex w-full flex-wrap items-center gap-2">
      {missing && (
        <span role="status" className="inline-flex items-center gap-1.5 text-[11px] font-bold text-warn">
          <AlertTriangle size={12} aria-hidden className="shrink-0" />
          {t('psalmResponseMissing')}
        </span>
      )}
      <input
        value={draft ?? ''}
        // Edit opens the field ready to type in; a field that is there because the response is missing waits to be clicked.
        autoFocus={!missing}
        onFocus={() => void syncPsalmDraft(date, readingType, draft ?? entry.response, display)}
        onChange={(e) => type(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') cancel();
        }}
        maxLength={160}
        disabled={disabled || busy}
        aria-label={t('psalmResponsePlaceholder')}
        placeholder={t('psalmResponsePlaceholder')}
        className="h-7 min-w-48 flex-1 rounded-md border border-fg/20 bg-panel px-2 text-xs text-fg normal-case outline-none focus:border-accent"
      />
      <button type="submit" disabled={disabled || busy || !draft?.trim()} className={`${small} border-warn/50 bg-warn/10 text-warn hover:bg-warn/20`}>
        {t('psalmResponseSave')}
      </button>
      {(!missing || draft !== null) && (
        <button type="button" onClick={cancel} disabled={busy} className={`${small} border-fg/20 text-fg hover:bg-fg/10`}>
          {t('psalmResponseCancel')}
        </button>
      )}
      {error && <span role="alert" className="text-[11px] text-danger">{error}</span>}
    </form>
  );
}

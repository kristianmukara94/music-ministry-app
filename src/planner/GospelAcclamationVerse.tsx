import { useEffect, useState } from 'react';
import { bridge } from '../live/bridge';
import { acclamationFor } from '../../shared/bible-draft.js';
import { expandReference } from '../../shared/reading-display.js';
import { acclamationMatches, gospelAcclamationOf } from '../../shared/plan-editor-rules.js';
import { bibleOf } from '../../shared/mass-language.js';
import { citationFor } from '../services/lectionaryService';
import { resolveCitationToText } from '../services/citationResolver';
import { useUi } from '../state/ui';
import { GOSPEL_ACCLAMATION } from '../lectionary/types';

/**
 * The day's Gospel Acclamation from the Lectionary, on slot 9's card: the acclamation, the verse and its reference. Shown only: a Holy Mass
 * plan cannot hold this reading (electron/mass-plans.js), so the slot stays free for its sung setting.
 */
export function GospelAcclamationVerse({ date, lang }: { date: string; lang: 'en' | 'tl' | 'ceb' }) {
  const revision = useUi((s) => s.lectionaryRevision);
  const [shown, setShown] = useState<{ response: string; verse: string; citation: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setShown(null);
    const show = async () => {
      const day = await bridge.lectionary.getDay(date);
      const row = day.readings.find((r) => r.readingType === GOSPEL_ACCLAMATION);
      const saved = row && gospelAcclamationOf(row.rawText, date, lang);
      if (!row || !saved) return;
      if (acclamationMatches(row.rawText, lang)) {
        if (!cancelled) setShown({ ...saved, citation: expandReference(row.citation.trim()) });
        return;
      }
      // Saved in another language: the same verse from the offline Bible of the plan's language, shown only and never saved. Where it
      // cannot be read, the acclamation stands alone.
      const citation = citationFor(day, GOSPEL_ACCLAMATION);
      const out = citation ? await resolveCitationToText(citation, GOSPEL_ACCLAMATION, bibleOf(lang), date).catch(() => null) : null;
      const drafted = out?.status === 'ok' ? gospelAcclamationOf(out.scripture.text, date, lang) : null;
      // The reference under that Bible's book name, with the saved chapter and verses.
      const numbers = citation.match(/\d+\s*[:.].*$/)?.[0];
      if (!cancelled) {
        setShown(
          out?.status === 'ok' && drafted
            ? { ...drafted, citation: numbers ? `${out.scripture.book} ${numbers}` : '' }
            : { response: acclamationFor(date, lang), verse: '', citation: '' },
        );
      }
    };
    void show().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [date, lang, revision]);

  if (!shown) return null;
  return (
    <div data-gospel-acclamation className="mt-1 flex min-w-0 items-start gap-2 normal-case">
      <p className="line-clamp-2 min-w-0 text-xs text-muted" title={`${shown.response} ${shown.verse}`}>
        <span className="font-semibold text-fg">℟. {shown.response}</span> {shown.verse}
      </p>
      {shown.citation && <span className="shrink-0 rounded-full border border-accent/40 bg-accent/10 px-2 text-[11px] font-semibold text-accent">{shown.citation}</span>}
    </div>
  );
}

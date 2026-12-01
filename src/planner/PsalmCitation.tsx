import { useEffect, useState } from 'react';
import { bridge } from '../live/bridge';
import { expandReference } from '../../shared/reading-display.js';
import { useUi } from '../state/ui';

/** The Scripture reference of a linked reading (`YYYY-MM-DD|Reading Type`), as saved in the Lectionary, or '' when none is. */
function useCitation(sourceId: string): string {
  const revision = useUi((s) => s.lectionaryRevision);
  const [citation, setCitation] = useState('');
  const [date, readingType] = sourceId.split('|');

  useEffect(() => {
    let cancelled = false;
    setCitation('');
    void bridge.lectionary
      .getDay(date)
      .then((day) => {
        if (!cancelled) setCitation(expandReference(day.readings.find((r) => r.readingType === readingType)?.citation.trim() ?? ''));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [date, readingType, revision]);

  return citation;
}

/**
 * A reading card's title. A title that only repeats the slot's name above it (`repeats`) gives way to the Scripture reference; without a
 * reference the title stays. Otherwise the title is kept, with a psalm's reference beside it.
 */
export function ReadingTitle({ sourceId, label, repeats, psalm }: { sourceId: string; label: string; repeats: boolean; psalm: boolean }) {
  const citation = useCitation(sourceId);
  const promoted = repeats && citation !== '';
  return (
    <>
      <span className={`min-w-0 text-sm text-fg ${promoted ? 'font-bold break-words normal-case' : 'truncate font-semibold'}`}>{promoted ? citation : label}</span>
      {psalm && !promoted && <PsalmCitation sourceId={sourceId} />}
    </>
  );
}

/** A linked Responsorial Psalm's reference, as a pill. Nothing when none is saved. */
export function PsalmCitation({ sourceId }: { sourceId: string }) {
  const citation = useCitation(sourceId);
  if (!citation) return null;
  // Written as a reference whatever the Planner's text case.
  return <span className="shrink-0 rounded-full border border-accent/40 bg-accent/10 px-2 text-[11px] font-semibold text-accent normal-case">{citation}</span>;
}

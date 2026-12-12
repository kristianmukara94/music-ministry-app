import { useEffect, useState } from 'react';
import { MessageSquareQuote, Undo2 } from 'lucide-react';
import { RESPONSE_LANGS, quickResponses, responseOnAir, responseShowAction, type ResponseLang } from '../../../shared/golive-quick.js';
import { mainLiveStatus } from '../../../shared/main-live.js';
import { dispatch, useLive } from '../../live/store';
import { restoreMainLive } from '../mainLive';
import { useGoLiveT } from '../strings';

const LANG_LABEL: Record<ResponseLang, string> = { en: 'EN', tl: 'TL', ceb: 'CEB' };

/**
 * The Liturgical Response Quick-Pad under the transport bar: the congregation's four responses in English, Tagalog or Cebuano (the Holy Mass
 * plan's own language first). One click projects a response at once as a direct show, so the Holy Mass or the lineup is parked at its exact
 * row and slide; Back to lineup puts that slide back (restoreMainLive).
 */
export function ResponsePad({ defaultLang }: { defaultLang: ResponseLang }) {
  const t = useGoLiveT();
  const [lang, setLang] = useState<ResponseLang>(defaultLang);
  // A plan of another language loaded: the pad follows it. The operator's own pick holds until then.
  useEffect(() => setLang(defaultLang), [defaultLang]);
  const liveFrame = useLive((s) => s.state.projector.live);
  const parked = useLive((s) => mainLiveStatus(s.state).parked);
  const showing = responseOnAir(liveFrame);
  const responses = quickResponses(lang);

  const project = (id: string) => {
    // A second click on the response on air clears it: back to the parked lineup, or blank when nothing is parked.
    if (showing?.lang === lang && showing.id === id) {
      if (parked) void restoreMainLive();
      else dispatch({ type: 'projector/clear' });
      return;
    }
    const action = responseShowAction(lang, id);
    if (action) dispatch(action);
  };

  return (
    <div role="group" aria-label={t('quickPadHeading')} className="flex flex-col gap-2 border-t border-line pt-3 short:gap-1.5 short:pt-2" data-response-pad>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-muted uppercase" title={t('quickPadTip')}>
          <MessageSquareQuote size={13} aria-hidden className="text-accent" />
          {t('quickPadHeading')}
        </span>
        <div className="flex items-center gap-2">
          {showing && parked && (
            <button
              type="button"
              onClick={() => void restoreMainLive()}
              title={t('quickPadBackTip')}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-ok bg-ok px-2.5 text-[11px] font-extrabold text-canvas transition hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ok/60 focus-visible:outline-none"
            >
              <Undo2 size={12} aria-hidden /> {t('quickPadBack')}
            </button>
          )}
          <div role="radiogroup" aria-label={t('quickPadLang')} className="flex overflow-hidden rounded-md border border-line text-[11px] font-bold">
            {RESPONSE_LANGS.map((code, i) => (
              <button
                key={code}
                type="button"
                role="radio"
                aria-checked={lang === code}
                onClick={() => setLang(code)}
                className={`px-2 py-1 transition focus-visible:bg-accent/25 focus-visible:outline-none ${i > 0 ? 'border-l border-line' : ''} ${
                  lang === code ? 'bg-accent/20 text-accent' : 'text-muted hover:bg-fg/10'
                }`}
              >
                {LANG_LABEL[code]}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-1.5 @2xl/work:grid-cols-4">
        {responses.map((r) => {
          const on = showing?.lang === lang && showing.id === r.id;
          return (
            <button
              key={r.id}
              type="button"
              aria-pressed={on}
              onClick={() => project(r.id)}
              title={`${t('quickPadTip')}\n${r.text}`}
              className={`relative flex min-h-9 short:min-h-8 min-w-0 items-center justify-center rounded-md border px-2 py-1 text-center text-xs leading-tight font-semibold transition focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none ${
                on ? 'border-warn bg-warn/20 text-warn ring-1 ring-warn' : 'border-fg/15 bg-panel-2 text-fg/85 hover:border-accent/60 hover:text-accent'
              }`}
            >
              {on && (
                <span className="absolute top-0.5 right-1 flex items-center gap-1 text-[9px] leading-none font-extrabold tracking-wider">
                  <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-warn" />
                  {t('quickPadLive')}
                </span>
              )}
              <span className="line-clamp-2">{r.text}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

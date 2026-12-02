import { useState } from 'react';
import { bridge } from '../live/bridge';
import type { LyT } from './strings';
import type { HymnLanguage } from './types';

const SELECT = 'h-8 min-w-0 flex-1 rounded-md border border-fg/15 bg-panel-2 px-2 text-xs text-fg outline-none focus:border-accent';
const BTN = 'h-8 shrink-0 rounded-md border border-fg/20 bg-panel-2 px-2.5 text-[11px] font-bold tracking-wide uppercase transition hover:bg-fg/10 disabled:cursor-not-allowed disabled:opacity-40';

/** Under the Library while songs are ticked: change the language or the song category of all of them at once. */
export function BatchTagBar({ ids, categoryNames, onSelectAll, onClear, onDone, onError, t }: {
  ids: number[];
  categoryNames: string[];
  onSelectAll: () => void;
  onClear: () => void;
  onDone: () => void;
  onError: (err: unknown) => void;
  t: LyT;
}) {
  const [language, setLanguage] = useState<HymnLanguage | ''>('');
  const [songCategory, setSongCategory] = useState('');
  const [busy, setBusy] = useState(false);

  const apply = async () => {
    setBusy(true);
    try {
      await bridge.lyrics.updateHymnTags(ids.map((id) => ({ id, language: language || undefined, songCategory: songCategory || undefined })));
      onDone();
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="group" aria-label={t('batchSelected', { n: ids.length })} className="flex shrink-0 flex-col gap-2 border-t border-accent/50 bg-accent/10 p-3">
      <div className="flex items-center gap-2">
        <span className="mr-auto text-xs font-bold text-fg">{t('batchSelected', { n: ids.length })}</span>
        <button type="button" onClick={onSelectAll} className={BTN}>{t('batchSelectAll')}</button>
        <button type="button" onClick={onClear} className={BTN}>{t('batchClear')}</button>
      </div>
      <div className="flex gap-2">
        <select value={language} onChange={(e) => setLanguage(e.target.value as HymnLanguage | '')} aria-label={t('batchLanguage')} className={SELECT}>
          <option value="">{t('batchLanguage')}</option>
          {(['EN', 'TL', 'CEB'] as const).map((code) => <option key={code} value={code}>{t(`lang_${code}`)}</option>)}
        </select>
        <select value={songCategory} onChange={(e) => setSongCategory(e.target.value)} aria-label={t('batchCategory')} className={SELECT}>
          <option value="">{t('batchCategory')}</option>
          {categoryNames.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
        <button type="button" disabled={busy || (!language && !songCategory)} onClick={() => void apply()} className={BTN}>{t('batchApply')}</button>
      </div>
    </div>
  );
}

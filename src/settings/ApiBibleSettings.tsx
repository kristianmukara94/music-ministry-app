import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, KeyRound, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { bridge } from '../live/bridge';
import type { ApiBibleCatalogEntry, ApiBibleStatus, ApiBibleSyncResult } from '../bible/types';
import { isCatholicOrPhilippine, sortByLabel, translationLabel } from '../../shared/api-bible.js';
import { Card, PageHeader, PRIMARY, SECONDARY, SUB } from './settingsUi';
import { confirmDialog } from '../components/AppDialog';

const api = bridge.bible.apiBible;
const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Settings → Content → API.Bible: the key, discovery of the Bibles it may use, and the list of what is registered in the reader. */
export function ApiBibleSettings() {
  const [status, setStatus] = useState<ApiBibleStatus | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ApiBibleSyncResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<ApiBibleCatalogEntry[] | null>(null);
  const [catholicOnly, setCatholicOnly] = useState(true);
  const [search, setSearch] = useState('');

  useEffect(() => {
    void api.status().then(setStatus).catch((err) => setError(errorText(err)));
  }, []);

  const connect = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      // A typed key is saved first; with the field empty, the saved key (or the server's) is used again.
      if (key.trim()) setStatus(await api.saveKey(key.trim()));
      setKey('');
      const synced = await api.sync();
      setResult(synced);
      setCatalog(synced.catalog);
      setStatus(await api.status());
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const forget = async () => {
    if (!(await confirmDialog('Remove the API.Bible key from this computer? Chapters already downloaded stay available offline.'))) return;
    setError(null);
    try {
      setStatus(await api.clearKey());
      setResult(null);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const toggle = async (entry: ApiBibleCatalogEntry, enabled: boolean) => {
    setError(null);
    try {
      setCatalog(await api.setEnabled(entry.id, enabled));
    } catch (err) {
      setError(errorText(err));
    }
  };

  const resetDefaults = async () => {
    if (!(await confirmDialog('Reset the Bible dropdown list to the Catholic and licensed Bibles? Bibles you switched on by hand are switched off again; downloaded text is kept.'))) return;
    setError(null);
    try {
      setCatalog(await api.resetDefaults());
    } catch (err) {
      setError(errorText(err));
    }
  };

  const all = catalog ?? status?.catalog ?? [];
  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return sortByLabel(
      all.filter(
        (b) =>
          (!catholicOnly || b.enabled || isCatholicOrPhilippine(b)) &&
          (!needle || `${b.id} ${b.name} ${b.languageName} ${b.license}`.toLowerCase().includes(needle)),
      ),
      (b) => translationLabel(b.id, b.name),
    );
  }, [all, catholicOnly, search]);
  const enabledCount = all.filter((b) => b.enabled).length;
  const hasKey = status?.hasKey ?? false;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Content"
        title="API.Bible"
        autoSave={false}
        description="Connect a free API.Bible key and the Catholic Bibles enabled on it appear in the Bible reader. Each chapter you open is saved on this computer, so it works offline at Holy Mass."
      />

      <Card id="apibible-key" title="API.Bible key" detail="Get a key under your App settings at api.bible. It is stored encrypted on this computer and never shown again in full.">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void connect();
          }}
        >
          <label className="flex min-w-64 flex-1 flex-col gap-1">
            <span className="eyebrow flex items-center gap-2"><KeyRound size={14} aria-hidden /> API.Bible Key</span>
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder={hasKey ? `${status?.keyMask ?? ''} (saved)` : 'Paste your key'}
              className="h-11 rounded-md border border-fg/15 bg-panel-2 px-3 font-mono text-sm outline-none focus:border-accent"
            />
          </label>
          <button type="submit" disabled={busy || (!key.trim() && !hasKey)} className={PRIMARY}>
            {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <RefreshCw size={14} aria-hidden />}
            {hasKey ? 'Refresh Versions' : 'Connect & Sync Bibles'}
          </button>
          {status?.hasKey && !status.fromServerEnv && (
            <button type="button" onClick={() => void forget()} className={SECONDARY}>
              <Trash2 size={14} aria-hidden /> Remove key
            </button>
          )}
        </form>
        {status?.fromServerEnv && <p className={SUB}>Using the key set as API_BIBLE_KEY on this computer.</p>}

        {error && (
          <p role="alert" className="flex items-start gap-2 text-sm text-danger">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden /> {error}
          </p>
        )}
        {result && !error && (
          <p role="status" className="flex items-start gap-2 text-sm text-fg/80">
            <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden /> {result.message}
          </p>
        )}
      </Card>

      <Card id="apibible-list" title="Bibles on this key" detail="Tick Show in Bible Dropdown for each version you want in the reader's TRANSLATION and COMPARE WITH lists. Nothing else is added.">
        {all.length === 0 ? (
          <p className="text-sm text-fg/70">None yet. Enter your key above and choose Connect & Sync Bibles.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Bibles"
                aria-label="Search Bibles"
                className="h-10 min-w-56 flex-1 rounded-md border border-fg/15 bg-panel-2 px-3 text-sm outline-none focus:border-accent"
              />
              <label className="flex items-center gap-2 text-sm text-fg">
                <input type="checkbox" checked={catholicOnly} onChange={(e) => setCatholicOnly(e.target.checked)} />
                Catholic &amp; Philippine Filter
              </label>
              <button type="button" onClick={() => void resetDefaults()} className={SECONDARY}>
                <RefreshCw size={14} aria-hidden /> Reset to Catholic &amp; Licensed Defaults
              </button>
            </div>
            <p className={SUB}>
              {catholicOnly
                ? 'Showing Catholic editions and English, Tagalog and Cebuano Bibles. Turn the filter off to browse every Open Access language.'
                : 'Showing every Bible on this key.'}{' '}
              {enabledCount} shown in the reader · {shown.length} of {all.length} listed.
            </p>
            {shown.length === 0 ? (
              <p className="text-sm text-fg/70">No Bible matches. Clear the search or turn off the filter.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-line">
                {shown.map((b) => (
                  <li key={b.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2">
                    <span className="w-24 shrink-0 font-mono text-sm font-bold text-accent">{b.id}</span>
                    <span className="min-w-0 flex-1 text-sm text-fg">{b.name}</span>
                    <span className={SUB}>{b.languageName || b.language}</span>
                    <span className={SUB}>{b.openAccess ? 'Open Access' : b.license}</span>
                    {b.cachedChapters > 0 && <span className={SUB}>{b.cachedChapters} chapters offline</span>}
                    <label className="flex items-center gap-2 text-sm text-fg">
                      <input type="checkbox" checked={b.enabled} onChange={(e) => void toggle(b, e.target.checked)} />
                      Show in Bible Dropdown
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        <p className={SUB}>
          NABRE stays in the list for your own Bible pack (.json, Zefania XML or OSIS XML), imported from the Bible reader. Daily Lectionary readings still
          come from cbcp.ph.
        </p>
      </Card>
    </div>
  );
}

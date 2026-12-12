import { BrowserWindow, app, dialog, ipcMain, safeStorage } from 'electron';
import { createApiBibleService, createKeyStore } from './api-bible.js';
import { createBibleService } from './bible-service.js';
import { importNabrePackFile, keepPackCopy, removeNabre } from './bible-pack.js';

export { BIBLE_SCOPES, createBibleService, ftsQuery } from './bible-service.js';

/** Registers the bible:* IPC channels. The renderer reads through these; it never touches SQLite. */
export function setupBible(db, { packDir = null } = {}) {
  // API.Bible: the key is kept encrypted in the app data folder; downloads report progress to every open window.
  const apiBible = createApiBibleService(db, {
    keyStore: createKeyStore(app.getPath('userData'), { safeStorage }),
    onProgress: (progress) => {
      for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send('apiBible:progress', progress);
    },
  });
  const service = createBibleService(db, { apiBible });
  const handle = (channel, fn) => ipcMain.handle(`bible:${channel}`, (_event, ...args) => fn(...args));

  handle('getTranslations', () => service.getTranslations());
  handle('getBooks', async (translationId) => {
    // Ask which books an API.Bible edition really has, but never let a slow or dead connection hold the list up for long.
    await Promise.race([service.refreshBooks(translationId).catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
    return service.getBooks(translationId);
  });
  handle('getChapters', (translationId, bookNumber) => service.getChapters(translationId, bookNumber));
  // Answers `{ ok, verses }` or `{ ok: false, reason, message }`; it does not throw, so no raw IPC error text reaches the reader.
  handle('getVerses', (translationId, bookNumber, chapter) => service.getVersesResult(translationId, bookNumber, chapter));
  handle('search', (input) => service.search(input));

  // The operator picks their own NABRE pack (nabre.json). Its text is never shipped with the app.
  ipcMain.handle('bible:importPack', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const options = {
      title: 'Import NABRE Bible pack',
      properties: ['openFile'],
      filters: [{ name: 'Bible pack (JSON, Zefania or OSIS XML)', extensions: ['json', 'xml'] }],
    };
    const { canceled, filePaths } = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    if (canceled || !filePaths[0]) return { canceled: true };
    const result = importNabrePackFile(db, filePaths[0]);
    if (packDir) keepPackCopy(packDir, filePaths[0]);
    return { canceled: false, ...result };
  });
  // Failures reach the renderer as plain messages (an Error's message survives IPC; its extra fields do not).
  const api = (channel, fn) => ipcMain.handle(`apiBible:${channel}`, (_event, ...args) => fn(...args));
  api('status', () => apiBible.status());
  api('saveKey', (key) => apiBible.saveKey(key));
  api('clearKey', () => apiBible.clearKey());
  api('sync', () => apiBible.syncVersions());
  api('setEnabled', (translationId, enabled) => apiBible.setEnabled(String(translationId), Boolean(enabled)));
  api('resetDefaults', () => apiBible.resetToDefaults());
  api('info',(translationId) => apiBible.info(translationId));
  api('copyright', (translationId, bookNumber, chapter) => apiBible.copyrightFor(translationId, bookNumber, chapter));
  api('startDownload', (translationId) => apiBible.startDownload(translationId));
  api('pauseDownload', (translationId) => apiBible.pauseDownload(translationId));
  api('resumeDownload', (translationId) => apiBible.resumeDownload(translationId));
  api('cancelDownload', (translationId) => apiBible.cancelDownload(translationId));
  api('clearCache', (translationId) => apiBible.clearCache(translationId));

  handle('removePack', () => {
    removeNabre(db, packDir);
    return { removed: true };
  });
  return service;
}

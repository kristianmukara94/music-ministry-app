const { contextBridge, ipcRenderer, webUtils } = require('electron');

// The sanctuary watchdog's heartbeat (electron/watchdog.js). The preload answers, not the page: it runs on the page's own thread, so a page
// stuck in a loop cannot answer, while one still loading already can. The main process only pings the projector.
ipcRenderer.on('watchdog:ping', (_event, seq) => ipcRenderer.send('watchdog:pong', seq));

contextBridge.exposeInMainWorld('apcc', {
  getState: () => ipcRenderer.invoke('live:get'),
  dispatch: (action) => ipcRenderer.send('live:dispatch', action),
  onState: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('live:state', handler);
    return () => ipcRenderer.removeListener('live:state', handler);
  },
  open: (target) => ipcRenderer.invoke('launch:open', target),
  /** The page's steps of the launch timeline (electron/startup-metrics.js). */
  startup: {
    mark: (name, at) => ipcRenderer.send('startup:mark', name, at),
  },
  /** Runs `callback({ toggle })` when Ctrl+Shift+A is pressed in any window (see electron/hotkeys.js). Returns the unsubscribe. */
  onSanctuaryAlertHotkey: (callback) => {
    const handler = (_event, payload) => callback(payload ?? { toggle: false });
    ipcRenderer.on('sanctuary-alert:toggle-modal', handler);
    return () => ipcRenderer.removeListener('sanctuary-alert:toggle-modal', handler);
  },

  /** The sanctuary display watchdog: its status for the Go Live badge, Force Failover, and the failover page's own channel. */
  watchdog: {
    status: () => ipcRenderer.invoke('watchdog:get'),
    onStatus: (callback) => {
      const handler = (_event, status) => callback(status);
      ipcRenderer.on('watchdog:status', handler);
      return () => ipcRenderer.removeListener('watchdog:status', handler);
    },
    force: (on) => ipcRenderer.invoke('watchdog:force', on),
    setMode: (mode) => ipcRenderer.invoke('watchdog:setMode', mode),
    failoverMode: () => ipcRenderer.invoke('watchdog:failoverMode'),
    onFailoverMode: (callback) => {
      const handler = (_event, mode) => callback(mode);
      ipcRenderer.on('watchdog:failover-mode', handler);
      return () => ipcRenderer.removeListener('watchdog:failover-mode', handler);
    },
    painted: (mode) => ipcRenderer.send('watchdog:failover-painted', mode),
  },

  /** The EDID lock: the projector pinned to a physical monitor on a physical GPU port (electron/edid-watchdog.js). */
  edid: {
    status: () => ipcRenderer.invoke('edid:get'),
    onStatus: (callback) => {
      const handler = (_event, status) => callback(status);
      ipcRenderer.on('edid:status', handler);
      return () => ipcRenderer.removeListener('edid:status', handler);
    },
    pin: () => ipcRenderer.invoke('edid:pin'),
    unpin: () => ipcRenderer.invoke('edid:unpin'),
  },

  announcements: {
    folders: () => ipcRenderer.invoke('announcements:folders'),
    slides: (folderId) => ipcRenderer.invoke('announcements:slides', folderId),
    createFolder: (name) => ipcRenderer.invoke('announcements:createFolder', name),
    renameFolder: (id, name) => ipcRenderer.invoke('announcements:renameFolder', id, name),
    deleteFolder: (id) => ipcRenderer.invoke('announcements:deleteFolder', id),
    importSlides: (folderId, lang) => ipcRenderer.invoke('announcements:import', folderId, lang),
    importPaths: (folderId, paths) => ipcRenderer.invoke('announcements:importPaths', folderId, paths),
    reorder: (folderId, slideIds) => ipcRenderer.invoke('announcements:reorder', folderId, slideIds),
    deleteSlide: (id) => ipcRenderer.invoke('announcements:deleteSlide', id),
    moveSlides: (ids, folderId) => ipcRenderer.invoke('announcements:moveSlides', ids, folderId),
    setNotes: (id, notes) => ipcRenderer.invoke('announcements:setNotes', id, notes),
    pickBackground: (lang) => ipcRenderer.invoke('announcements:pickBackground', lang),
    discardBackground: (name) => ipcRenderer.invoke('announcements:discardBackground', name),
    createTextSlides: (folderId, pages, backgroundName, style) =>
      ipcRenderer.invoke('announcements:createTextSlides', folderId, pages, backgroundName, style),
  },

  /** Find Lyrics: the web browser in the console. Web pages themselves never have this bridge (electron/web-lyrics.js). */
  webLyrics: {
    /** Calls `callback(state)` whenever the page, its address or its loading changes. Returns a function that stops listening. */
    onState: (callback) => {
      const handler = (_event, state) => callback(state);
      ipcRenderer.on('weblyrics:state', handler);
      return () => ipcRenderer.removeListener('weblyrics:state', handler);
    },
    open: () => ipcRenderer.invoke('weblyrics:open'),
    close: () => ipcRenderer.invoke('weblyrics:close'),
    /** Opens a web address, or searches a source for some words. Resolves to `{ url }` or `{ error }`. */
    go: (text, source) => ipcRenderer.invoke('weblyrics:go', text, source),
    /** 'back', 'forward', 'reload' or 'stop'. */
    run: (action) => ipcRenderer.invoke('weblyrics:run', action),
    /** Where the web page goes in the window, in CSS pixels, and whether it is shown. */
    place: (rect, visible) => ipcRenderer.invoke('weblyrics:place', rect, visible),
    focus: (where) => ipcRenderer.invoke('weblyrics:focus', where),
    /** Reads the song on the page. Resolves to `{ song, url }` or `{ error }`. */
    read: () => ipcRenderer.invoke('weblyrics:read'),
    /** Puts the page's words on the clipboard. Resolves to `{ copied }` (lines) or `{ error }`. */
    copy: () => ipcRenderer.invoke('weblyrics:copy'),
  },

  lyrics: {
    /** Calls `callback(id)` when a song changes in any window. Returns a function that stops listening. */
    onChanged: (callback) => {
      const handler = (_event, id) => callback(id);
      ipcRenderer.on('lyrics:changed', handler);
      return () => ipcRenderer.removeListener('lyrics:changed', handler);
    },
    listHymns: (filter) => ipcRenderer.invoke('lyrics:listHymns', filter),
    getHymn: (id) => ipcRenderer.invoke('lyrics:getHymn', id),
    createHymn: (input) => ipcRenderer.invoke('lyrics:createHymn', input),
    /** Saves several songs; one result per song, in order. */
    createHymns: (inputs) => ipcRenderer.invoke('lyrics:createHymns', inputs),
    /** Songs already in the library with this title or hymnal code: `{ title, code }`. */
    findSongMatches: (input) => ipcRenderer.invoke('lyrics:findSongMatches', input),
    /** Saves a song from Find Lyrics, under the import's own title rules. */
    importHymn: (input) => ipcRenderer.invoke('lyrics:importHymn', input),
    /** The Chord Editor's save: `{ musicalKey, stanzas }`. */
    saveChords: (id, input) => ipcRenderer.invoke('lyrics:saveChords', id, input),
    deleteHymn: (id) => ipcRenderer.invoke('lyrics:deleteHymn', id),
    listDeletedHymns: () => ipcRenderer.invoke('lyrics:listDeletedHymns'),
    undoDeleteHymn: (id) => ipcRenderer.invoke('lyrics:undoDeleteHymn', id),
    editHymn: (id, input) => ipcRenderer.invoke('lyrics:editHymn', id, input),
    editLyrics: (id, raw) => ipcRenderer.invoke('lyrics:editLyrics', id, raw),
    splitStanza: (id, index, parts) => ipcRenderer.invoke('lyrics:splitStanza', id, index, parts),
    hymnalAudit: () => ipcRenderer.invoke('lyrics:hymnalAudit'),
    stripSongChords: (ids) => ipcRenderer.invoke('lyrics:stripSongChords', ids),
    updateHymnTags: (changes) => ipcRenderer.invoke('lyrics:updateHymnTags', changes),
    listSetlists: () => ipcRenderer.invoke('lyrics:listSetlists'),
    createSetlist: (input) => ipcRenderer.invoke('lyrics:createSetlist', input),
    deleteSetlist: (id) => ipcRenderer.invoke('lyrics:deleteSetlist', id),
    getSetlist: (id) => ipcRenderer.invoke('lyrics:getSetlist', id),
    saveSetlist: (id, hymnIds) => ipcRenderer.invoke('lyrics:saveSetlist', id, hymnIds),
    setStyle: (id, style) => ipcRenderer.invoke('lyrics:setStyle', id, style),
    saveDefaultSlides: (id, slides) => ipcRenderer.invoke('lyrics:saveDefaultSlides', id, slides),
    importFile: () => ipcRenderer.invoke('lyrics:importFile'),
    /** Saves the songs in `ids` (null: every song) to a song file. Resolves to null when the save dialog is cancelled. */
    exportSongs: (ids) => ipcRenderer.invoke('lyrics:exportSongs', ids),
    /** Picks a song file and says what importing it would do. Nothing is written. */
    importSongsPreview: () => ipcRenderer.invoke('lyrics:importSongsPreview'),
    importSongsApply: (token, mode) => ipcRenderer.invoke('lyrics:importSongsApply', token, mode),
    importSongsCancel: (token) => ipcRenderer.invoke('lyrics:importSongsCancel', token),
    /** Opens the file picker for a Word or text file of many songs. Resolves to its path, or null. */
    pickBatchFile: () => ipcRenderer.invoke('lyrics:pickBatchFile'),
    /** Reads a Word or text file of many songs, as lines. */
    readBatchFile: (filePath) => ipcRenderer.invoke('lyrics:readBatchFile', filePath),
    listSongCategories: () => ipcRenderer.invoke('lyrics:listSongCategories'),
    createSongCategory: (input) => ipcRenderer.invoke('lyrics:createSongCategory', input),
    renameSongCategory: (id, input) => ipcRenderer.invoke('lyrics:renameSongCategory', id, input),
    deleteSongCategory: (id) => ipcRenderer.invoke('lyrics:deleteSongCategory', id),
  },

  lectionary: {
    getDay: (date) => ipcRenderer.invoke('lectionary:getDay', date),
    saveReading: (input) => ipcRenderer.invoke('lectionary:saveReading', input),
    ensurePsalm: (input) => ipcRenderer.invoke('lectionary:ensurePsalm', input),
    clearReading: (date, readingType) => ipcRenderer.invoke('lectionary:clearReading', date, readingType),
    setSeasonInfo: (date, seasonInfo) => ipcRenderer.invoke('lectionary:setSeasonInfo', date, seasonInfo),
    overview: (from, to) => ipcRenderer.invoke('lectionary:overview', from, to),
    fetchCbcpDay: (date, options) => ipcRenderer.invoke('lectionary:fetchCbcpDay', date, options),
    syncCbcp: (from, days) => ipcRenderer.invoke('lectionary:syncCbcp', from, days),
    ensureCbcp: (from, days) => ipcRenderer.invoke('lectionary:ensureCbcp', from, days),
    exportJSON: () => ipcRenderer.invoke('lectionary:exportJSON'),
    importJSON: () => ipcRenderer.invoke('lectionary:importJSON'),
  },

  rosary: {
    getMysteries: () => ipcRenderer.invoke('rosary:get-mysteries'),
    getPrayers: () => ipcRenderer.invoke('rosary:get-prayers'),
    saveMystery: (input) => ipcRenderer.invoke('rosary:saveMystery', input),
    savePrayer: (input) => ipcRenderer.invoke('rosary:savePrayer', input),
    exportJSON: () => ipcRenderer.invoke('rosary:exportJSON'),
    importPreview: () => ipcRenderer.invoke('rosary:importPreview'),
    importApply: (token) => ipcRenderer.invoke('rosary:importApply', token),
    importCancel: (token) => ipcRenderer.invoke('rosary:importCancel', token),
  },

  files: {
    /** The file system path of a file the operator dropped on the window. */
    pathFor: (file) => webUtils.getPathForFile(file),
  },

  bible: {
    getTranslations: () => ipcRenderer.invoke('bible:getTranslations'),
    getBooks: (translationId) => ipcRenderer.invoke('bible:getBooks', translationId),
    getChapters: (translationId, bookNumber) => ipcRenderer.invoke('bible:getChapters', translationId, bookNumber),
    /** The structured answer: `{ ok: true, verses }` or `{ ok: false, reason, message }`. */
    getVersesResult: (translationId, bookNumber, chapter) => ipcRenderer.invoke('bible:getVerses', translationId, bookNumber, chapter),
    /** The verses, or a rejection with a plain message (no Electron IPC wrapper). For callers that only want the text. */
    getVerses: async (translationId, bookNumber, chapter) => {
      const result = await ipcRenderer.invoke('bible:getVerses', translationId, bookNumber, chapter);
      if (result && result.ok === false) throw Object.assign(new Error(result.message), { reason: result.reason });
      return result.verses;
    },
    search: (input) => ipcRenderer.invoke('bible:search', input),
    importPack: () => ipcRenderer.invoke('bible:importPack'),
    removePack: () => ipcRenderer.invoke('bible:removePack'),
    apiBible: {
      status: () => ipcRenderer.invoke('apiBible:status'),
      saveKey: (key) => ipcRenderer.invoke('apiBible:saveKey', key),
      clearKey: () => ipcRenderer.invoke('apiBible:clearKey'),
      sync: () => ipcRenderer.invoke('apiBible:sync'),
      setEnabled: (translationId, enabled) => ipcRenderer.invoke('apiBible:setEnabled', translationId, enabled),
      resetDefaults: () => ipcRenderer.invoke('apiBible:resetDefaults'),
      info: (translationId) => ipcRenderer.invoke('apiBible:info', translationId),
      copyright: (translationId, bookNumber, chapter) => ipcRenderer.invoke('apiBible:copyright', translationId, bookNumber, chapter),
      startDownload: (translationId) => ipcRenderer.invoke('apiBible:startDownload', translationId),
      pauseDownload: (translationId) => ipcRenderer.invoke('apiBible:pauseDownload', translationId),
      resumeDownload: (translationId) => ipcRenderer.invoke('apiBible:resumeDownload', translationId),
      cancelDownload: (translationId) => ipcRenderer.invoke('apiBible:cancelDownload', translationId),
      clearCache: (translationId) => ipcRenderer.invoke('apiBible:clearCache', translationId),
      /** Calls `callback(progress)` while a full-Bible download runs. Returns a function that stops listening. */
      onProgress: (callback) => {
        const handler = (_event, progress) => callback(progress);
        ipcRenderer.on('apiBible:progress', handler);
        return () => ipcRenderer.removeListener('apiBible:progress', handler);
      },
    },
  },

  plans: {
    list: () => ipcRenderer.invoke('plans:list'),
    create: (input) => ipcRenderer.invoke('plans:create', input),
    deletePlan: (id) => ipcRenderer.invoke('plans:delete', id),
    duplicate: (id) => ipcRenderer.invoke('plans:duplicate', id),
    get: (id) => ipcRenderer.invoke('plans:get', id),
    save: (id, items) => ipcRenderer.invoke('plans:save', id, items),
    setLanguage: (id, language) => ipcRenderer.invoke('plans:setLanguage', id, language),
    setSchedule: (id, schedule) => ipcRenderer.invoke('plans:setSchedule', id, schedule),
    slotTitle: (id) => ipcRenderer.invoke('plans:slotTitle', id),
    setSlotTitle: (id, show) => ipcRenderer.invoke('plans:setSlotTitle', id, show),
    listTemplates: () => ipcRenderer.invoke('plans:listTemplates'),
    getTemplate: (id) => ipcRenderer.invoke('plans:getTemplate', id),
    saveTemplate: (input) => ipcRenderer.invoke('plans:saveTemplate', input),
    deleteTemplate: (id) => ipcRenderer.invoke('plans:deleteTemplate', id),
  },

  // Annual Planner Cleanup: deletes a year's (or chosen months') plans, and writes them to a backup first when asked.
  plannerCleanup: {
    deletePlans: (request) => ipcRenderer.invoke('plannerCleanup:delete', request),
    exportBackup: (request) => ipcRenderer.invoke('plannerCleanup:exportBackup', request),
  },

  // Each plan's own default look for its slides (Plan Appearance): `kind` is 'mass' or 'pw'.
  planAppearance: {
    get: (kind, id) => ipcRenderer.invoke('planAppearance:get', kind, id),
    set: (kind, id, appearance) => ipcRenderer.invoke('planAppearance:set', kind, id, appearance),
  },

  // The parish's own title for a calendar day, shown in place of its Ordo name.
  calendar: {
    getDayNotes: () => ipcRenderer.invoke('calendar:get_day_notes'),
    saveDayNote: (date, note) => ipcRenderer.invoke('calendar:save_day_note', date, note),
    deleteDayNote: (date) => ipcRenderer.invoke('calendar:delete_day_note', date),
  },

  pw: {
    listSessions: () => ipcRenderer.invoke('pw:listSessions'),
    createSession: (input) => ipcRenderer.invoke('pw:createSession', input),
    getSession: (id) => ipcRenderer.invoke('pw:getSession', id),
    saveSession: (id, input) => ipcRenderer.invoke('pw:saveSession', id, input),
    deleteSession: (id) => ipcRenderer.invoke('pw:deleteSession', id),
    duplicateSession: (id) => ipcRenderer.invoke('pw:duplicateSession', id),
    listTemplates: () => ipcRenderer.invoke('pw:listTemplates'),
    saveAsTemplate: (sessionId, name) => ipcRenderer.invoke('pw:saveAsTemplate', sessionId, name),
    deleteTemplate: (id) => ipcRenderer.invoke('pw:deleteTemplate', id),
    listTags: () => ipcRenderer.invoke('pw:listTags'),
    setTag: (hymnId, segmentKey, on) => ipcRenderer.invoke('pw:setTag', hymnId, segmentKey, on),
    onChanged: (callback) => {
      const handler = (_event, sessionId) => callback(sessionId);
      ipcRenderer.on('pw:changed', handler);
      return () => ipcRenderer.removeListener('pw:changed', handler);
    },
  },

  notes: {
    list: () => ipcRenderer.invoke('notes:list'),
    get: (id) => ipcRenderer.invoke('notes:get', id),
    save: (input) => ipcRenderer.invoke('notes:save', input),
    /** Go Live's own copy of an item for `owner` (a plan or a lineup card); never changes a Liturgical Content Hub entry. */
    saveCopy: (input, owner) => ipcRenderer.invoke('notes:saveCopy', input, owner),
    remove: (id) => ipcRenderer.invoke('notes:delete', id),
    /** Runs `callback({ id, removed })` whenever a note is saved or deleted, in any window. Returns the unsubscribe. */
    onChanged: (callback) => {
      const handler = (_event, change) => callback(change);
      ipcRenderer.on('notes:changed', handler);
      return () => ipcRenderer.removeListener('notes:changed', handler);
    },
  },
  /** The parish's own words for the Holy Mass Order parts. A part with none shows the standard Missal text. */
  massOrder: {
    list: () => ipcRenderer.invoke('massOrder:list'),
    /** Saves words and titles for the languages given: { en?, tl?, ceb? }, each { text, title }, null keeping the standard one. */
    saveAll: (partId, entries) => ipcRenderer.invoke('massOrder:saveAll', partId, entries),
    /** Makes a parish item (Act of Spiritual Communion…). Resolves to its id. */
    create: (entries) => ipcRenderer.invoke('massOrder:create', entries),
    reset: (partId, lang) => ipcRenderer.invoke('massOrder:reset', partId, lang),
    /** Deletes a parish item. */
    remove: (partId) => ipcRenderer.invoke('massOrder:delete', partId),
    /** Called after any window changes the words. Returns the function that stops listening. */
    onChanged: (callback) => {
      const handler = () => callback();
      ipcRenderer.on('massOrder:changed', handler);
      return () => ipcRenderer.removeListener('massOrder:changed', handler);
    },
  },
  displays: {
    list: () => ipcRenderer.invoke('display:list'),
    identify: () => ipcRenderer.invoke('display:identify'),
  },

  quickLive: {
    projectorOpen: () => ipcRenderer.invoke('check-projector-window'),
    logSpontaneous: (input) => ipcRenderer.invoke('log-spontaneous-song', input),
  },

  projector: {
    save: (patch) => ipcRenderer.invoke('projector:save', patch),
    openConfidenceWindow: () => ipcRenderer.invoke('projector:openConfidenceWindow'),
  },

  welcome: {
    save: (patch) => ipcRenderer.invoke('welcome:save', patch),
  },

  lowerThird: {
    save: (patch) => ipcRenderer.invoke('lowerThird:save', patch),
    info: () => ipcRenderer.invoke('lowerThird:info'),
  },

  vault: {
    status: () => ipcRenderer.invoke('vault:status'),
    setup: (passphrase) => ipcRenderer.invoke('vault:setup', { passphrase: String(passphrase ?? '') }),
    unlock: (passphrase) => ipcRenderer.invoke('vault:unlock', { passphrase: String(passphrase ?? '') }),
    lock: () => ipcRenderer.invoke('vault:lock'),
    changePassphrase: (current, next) => ipcRenderer.invoke('vault:change-passphrase', { current: String(current ?? ''), next: String(next ?? '') }),
    disable: (passphrase) => ipcRenderer.invoke('vault:disable', { passphrase: String(passphrase ?? '') }),
  },

  cloud: {
    status: () => ipcRenderer.invoke('cloud:status'),
    link: (code, label) => ipcRenderer.invoke('cloud:link', { code, label }),
    unlink: () => ipcRenderer.invoke('cloud:unlink'),
    createWebUser: ({ username, displayName, role }) => ipcRenderer.invoke('cloud:create-web-user', { username, displayName, role }),
    songsStatus: () => ipcRenderer.invoke('cloud:songs-status'),
    plansStatus: () => ipcRenderer.invoke('cloud:plans-status'),
    syncSongsNow: () => ipcRenderer.invoke('cloud:songs-sync-now'),
    saveAddress: (address) => ipcRenderer.invoke('cloud:save-address', { address: String(address ?? '') }),
    createChurchAdmin: ({ setupKey, churchName, username, displayName, deviceLabel }) =>
      ipcRenderer.invoke('cloud:create-church-admin', { setupKey, churchName, username, displayName, deviceLabel }),
    defaultLabel: () => ipcRenderer.invoke('cloud:defaultLabel'),
    renewLicense: (setupKey) => ipcRenderer.invoke('cloud:renew-license', { setupKey }),
    themeStatus: () => ipcRenderer.invoke('cloud:theme-status'),
    openWebsite: () => ipcRenderer.invoke('cloud:open-website'),
    syncNow: () => ipcRenderer.invoke('cloud:sync-now'),
    retryFailedPlans: () => ipcRenderer.invoke('cloud:plans-retry'),
    forcePushPlans: () => ipcRenderer.invoke('cloud:plans-force-push'),
    pushThemeNow: () => ipcRenderer.invoke('cloud:theme-push-now'),
    autoSync: () => ipcRenderer.invoke('cloud:auto-sync'),
    setAutoSync: (on) => ipcRenderer.invoke('cloud:set-auto-sync', { on: on !== false }),
    activity: () => ipcRenderer.invoke('cloud:activity'),
    diagnostics: () => ipcRenderer.invoke('cloud:diagnostics'),
  },

  license: {
    get: () => ipcRenderer.invoke('license:get'),
    onChanged: (callback) => {
      const handler = (_event, status) => callback(status);
      ipcRenderer.on('license:changed', handler);
      return () => ipcRenderer.removeListener('license:changed', handler);
    },
  },

  remoteView: {
    get: () => ipcRenderer.invoke('remoteView:get'),
    save: (patch) => ipcRenderer.invoke('remoteView:save', patch),
    saveMusician: (patch) => ipcRenderer.invoke('remoteView:saveMusician', patch),
    getNetworkInfo: (role) => ipcRenderer.invoke('remoteView:getNetworkInfo', role),
    disconnect: (role, ip) => ipcRenderer.invoke('remoteView:disconnect', { role, ip }),
    disconnectAll: () => ipcRenderer.invoke('remoteView:disconnectAll'),
    setAdapter: (name) => ipcRenderer.invoke('remoteView:setAdapter', name),
    open: (role, tv) => ipcRenderer.invoke('remoteView:open', { role, tv }),
    checkLan: () => ipcRenderer.invoke('remoteView:checkLan'),
  },

  // Nearby TV Cast (electron/tv-cast-manager.js).
  tvCast: {
    status: () => ipcRenderer.invoke('tvCast:status'),
    scan: () => ipcRenderer.invoke('tvCast:scan'),
    addByIp: (input) => ipcRenderer.invoke('tvCast:addByIp', input),
    cast: (id, feed) => ipcRenderer.invoke('tvCast:cast', { id, feed }),
    castAll: () => ipcRenderer.invoke('tvCast:castAll'),
    disconnect: (id) => ipcRenderer.invoke('tvCast:disconnect', id),
    stopAll: () => ipcRenderer.invoke('tvCast:stopAll'),
    setFeed: (id, feed) => ipcRenderer.invoke('tvCast:setFeed', { id, feed }),
    openWindowsDisplay: () => ipcRenderer.invoke('tvCast:openWindowsDisplay'),
  },

  // Print Lineup (electron/print-lineup.js): the system Print dialog, or Save as PDF.
  lineup: {
    print: (job) => ipcRenderer.invoke('lineup:print', job),
    savePdf: (job) => ipcRenderer.invoke('lineup:save-pdf', job),
    openPdf: (job) => ipcRenderer.invoke('lineup:open-pdf', job),
  },

  // The license certificate (electron/license-certificate.js): the system Print dialog, or Save as PDF.
  certificate: {
    print: (job) => ipcRenderer.invoke('certificate:print', job),
    savePdf: (job) => ipcRenderer.invoke('certificate:save-pdf', job),
  },

  library: {
    export: (options) => ipcRenderer.invoke('library:export', options),
    open: () => ipcRenderer.invoke('library:open'),
    import: (choices) => ipcRenderer.invoke('library:import', choices),
    cancel: () => ipcRenderer.invoke('library:cancel'),
  },

  whiteboard: {
    list: () => ipcRenderer.invoke('whiteboard:list'),
    save: (input) => ipcRenderer.invoke('whiteboard:save', input),
    get: (id) => ipcRenderer.invoke('whiteboard:get', id),
    /** Changes a PowerPoint slide into an editable slide, in place, with the text and design given. */
    makeEditable: (id, input) => ipcRenderer.invoke('whiteboard:makeEditable', id, input),
    /** Turns an edited PowerPoint slide back into its picture. */
    restorePicture: (id) => ipcRenderer.invoke('whiteboard:restorePicture', id),
    /** The PowerPoint file a slide came from, and its number there, or null. */
    pptxSource: (id) => ipcRenderer.invoke('whiteboard:pptxSource', id),
    /** Asks for that file and takes its slides apart, so their words become text boxes. Null if cancelled. */
    layersFromFile: (id) => ipcRenderer.invoke('whiteboard:layersFromFile', id),
    /** Opens the slide in its own editor window. Resolves true once a window is open or already was. */
    openEditor: (id) => ipcRenderer.invoke('whiteboard:openEditor', id),
    /** Called after any window changes a Whiteboard slide or folder. Returns the function that stops listening. */
    onChanged: (callback) => {
      const handler = () => callback();
      ipcRenderer.on('whiteboard:changed', handler);
      return () => ipcRenderer.removeListener('whiteboard:changed', handler);
    },
    /** The editor window is being closed: write any change still waiting, then call `editorFlushed`. */
    onEditorFlush: (callback) => {
      const handler = () => callback();
      ipcRenderer.on('editor:flush', handler);
      return () => ipcRenderer.removeListener('editor:flush', handler);
    },
    editorFlushed: () => ipcRenderer.send('editor:flushed'),
    /** Closes this editor window, after any change still waiting is saved. */
    closeEditor: () => ipcRenderer.send('editor:close'),
    remove: (id) => ipcRenderer.invoke('whiteboard:delete', id),
    removeMany: (ids) => ipcRenderer.invoke('whiteboard:deleteMany', ids),
    clearUnfiled: () => ipcRenderer.invoke('whiteboard:clearUnfiled'),
    rename: (id, title) => ipcRenderer.invoke('whiteboard:rename', id, title),
    setNotes: (id, notes) => ipcRenderer.invoke('whiteboard:setNotes', id, notes),
    reorder: (ids) => ipcRenderer.invoke('whiteboard:reorder', ids),
    folders: () => ipcRenderer.invoke('whiteboard:folders'),
    createFolder: (name) => ipcRenderer.invoke('whiteboard:createFolder', name),
    renameFolder: (id, name) => ipcRenderer.invoke('whiteboard:renameFolder', id, name),
    deleteFolder: (id) => ipcRenderer.invoke('whiteboard:deleteFolder', id),
    move: (ids, folderId) => ipcRenderer.invoke('whiteboard:move', ids, folderId),
    moveSelectedToFolder: (request) => ipcRenderer.invoke('whiteboard:moveSelectedToFolder', request),
    importPowerPoint: (folderId) => ipcRenderer.invoke('whiteboard:importPowerPoint', folderId),
    /** Called as a PowerPoint import goes on, with { currentSlide, totalSlides, percentage, statusText, ... }. Returns the function that stops listening. */
    onImportProgress: (callback) => {
      const handler = (_event, progress) => callback(progress);
      ipcRenderer.on('powerpoint:import-progress', handler);
      return () => ipcRenderer.removeListener('powerpoint:import-progress', handler);
    },
  },

  media: {
    list: () => ipcRenderer.invoke('media:list'),
    importMedia: (folderId = null) => ipcRenderer.invoke('media:import', folderId),
    /** Imports files dropped on the window. The paths are read here, where the File objects still carry them. */
    importFiles: (files, folderId = null) =>
      ipcRenderer.invoke('media:importPaths', Array.from(files, (file) => webUtils.getPathForFile(file)).filter(Boolean), folderId),
    deleteMedia: (id) => ipcRenderer.invoke('media:delete', id),
    rename: (id, name) => ipcRenderer.invoke('media:rename', id, name),
    reveal: (id) => ipcRenderer.invoke('media:reveal', id),
    folders: () => ipcRenderer.invoke('media:folders'),
    createFolder: (name) => ipcRenderer.invoke('media:createFolder', name),
    deleteFolder: (id) => ipcRenderer.invoke('media:deleteFolder', id),
    moveToFolder: (id, folderId) => ipcRenderer.invoke('media:moveToFolder', id, folderId),
    /** Media Studio: non-destructive edits, a new library thumbnail (poster frame), and a baked copy saved as a new item. */
    saveEditSettings: (id, settings) => ipcRenderer.invoke('media:save-edit-settings', id, settings),
    updateThumbnail: (id, bytes) => ipcRenderer.invoke('media:update-thumbnail', id, bytes),
    saveEditedCopy: (id, bytes, name) => ipcRenderer.invoke('media:save-edited-copy', id, bytes, name),
    /** Background events: a conversion finished (`changed`), or failed (`remux-failed`). */
    onEvent: (callback) => {
      const handler = (_event, payload) => callback(payload);
      ipcRenderer.on('media:event', handler);
      return () => ipcRenderer.removeListener('media:event', handler);
    },
  },

  thumb: {
    onJob: (callback) => {
      const handler = (_event, job) => callback(job);
      ipcRenderer.on('thumb:job', handler);
      return () => ipcRenderer.removeListener('thumb:job', handler);
    },
    finish: (result) => ipcRenderer.send('thumb:finish', result),
  },

  config: {
    get: () => ipcRenderer.invoke('config:get'),
    setLanguage: (lang) => ipcRenderer.invoke('config:setLanguage', lang),
    setTheme: (theme) => ipcRenderer.invoke('config:setTheme', theme),
    acceptEula: (registration) => ipcRenderer.invoke('config:acceptEula', registration),
    updateRegistration: (registration) => ipcRenderer.invoke('config:updateRegistration', registration),
    changeLocation: () => ipcRenderer.invoke('config:changeLocation'),
    backup: () => ipcRenderer.invoke('config:backup'),
    storageStats: () => ipcRenderer.invoke('config:storageStats'),
    revealDatabase: () => ipcRenderer.invoke('config:revealDatabase'),
    openMediaFolder: () => ipcRenderer.invoke('config:openMediaFolder'),
    onMigrationProgress: (callback) => {
      const handler = (_event, progress) => callback(progress);
      ipcRenderer.on('config:migrationProgress', handler);
      return () => ipcRenderer.removeListener('config:migrationProgress', handler);
    },
    onThemeChanged: (callback) => {
      const handler = (_event, theme) => callback(theme);
      ipcRenderer.on('config:themeChanged', handler);
      return () => ipcRenderer.removeListener('config:themeChanged', handler);
    },
  },

  // The parish profile: name and logo (electron/church-profile.js).
  church: {
    getProfile: () => ipcRenderer.invoke('church:get_profile'),
    saveProfile: (input) => ipcRenderer.invoke('church:save_profile', input),
    onChanged: (callback) => {
      const handler = (_event, profile) => callback(profile);
      ipcRenderer.on('church:changed', handler);
      return () => ipcRenderer.removeListener('church:changed', handler);
    },
  },

  system: {
    health: () => ipcRenderer.invoke('system:health'),
    /** Gives this page's window the keyboard again (electron/focus-restore.js). Resolves true when it did. */
    ensureFocus: () => ipcRenderer.invoke('window:ensure-focus'),
  },

  database: {
    importBackup: () => ipcRenderer.invoke('db:import-backup'),
    exportFullBackup: () => ipcRenderer.invoke('db:export-full-backup'),
    restoreFullBackup: () => ipcRenderer.invoke('db:restore-full-backup'),
    onBackupProgress: (callback) => {
      const handler = (_event, progress) => callback(progress);
      ipcRenderer.on('db:backup-progress', handler);
      return () => ipcRenderer.removeListener('db:backup-progress', handler);
    },
  },

  pdf: {
    onConvert: (callback) => {
      const handler = (_event, job) => callback(job);
      ipcRenderer.on('pdf:convert', handler);
      return () => ipcRenderer.removeListener('pdf:convert', handler);
    },
    finish: (result) => ipcRenderer.send('pdf:finish', result),
  },

  updates: {
    getState: () => ipcRenderer.invoke('UPDATES_GET_STATE'),
    check: () => ipcRenderer.invoke('CHECK_FOR_UPDATES'),
    /** `force` downloads even on a metered connection when the operator has chosen to pause on those. */
    download: (force = false) => ipcRenderer.invoke('START_UPDATE_DOWNLOAD', { force: force === true }),
    restart: () => ipcRenderer.invoke('RESTART_AND_INSTALL_UPDATE'),
    setChannel: (channel) => ipcRenderer.invoke('updater:set-channel', channel),
    skipVersion: (version) => ipcRenderer.invoke('updater:skip-version', version),
    remindLater: () => ipcRenderer.invoke('updater:remind-later'),
    setPauseOnMetered: (enabled) => ipcRenderer.invoke('updater:set-pause-on-metered', enabled),
    getReleaseHistory: () => ipcRenderer.invoke('updater:get-history'),
    // The main process opens the URLs of the update it found itself; the page never passes a URL.
    openReleasePage: () => ipcRenderer.invoke('updater:open-release'),
    openDownloadPage: () => ipcRenderer.invoke('updater:open-download'),
    checkForUpdates: () => ipcRenderer.invoke('app:check-for-updates'),
    downloadUpdate: (force = false) => ipcRenderer.invoke('START_UPDATE_DOWNLOAD', { force: force === true }),
    installUpdate: () => ipcRenderer.invoke('RESTART_AND_INSTALL_UPDATE'),
    onUpdateStatus: (callback) => updateEvents(callback),
    /** Update events, as `{ channel, payload }`. The channel says what happened; the payload carries its details. */
    onEvent: (callback) => updateEvents(callback),
  },
});

/** Update events, as `{ channel, payload }`. Returns the function that removes every listener it added. */
function updateEvents(callback) {
  const channels = ['UPDATE_CHECKING', 'UPDATE_AVAILABLE', 'UPDATE_NOT_AVAILABLE', 'UPDATE_PROGRESS', 'UPDATE_PAUSED', 'UPDATE_DOWNLOADED', 'UPDATE_ERROR'];
  const handlers = channels.map((channel) => {
    const handler = (_event, payload) => callback({ channel, payload });
    ipcRenderer.on(channel, handler);
    return [channel, handler];
  });
  return () => handlers.forEach(([channel, handler]) => ipcRenderer.removeListener(channel, handler));
}

import { dialog, ipcMain, BrowserWindow, nativeImage, shell } from 'electron';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { MEDIA_SCHEME, registerMediaRoute } from './protocol.js';
import { createVideoThumbnailer } from './video-thumbnailer.js';
import { getAssetRoot, relPath, resolveAsset } from './assets.js';
import { LITURGICAL_BACKDROPS } from '../shared/liturgical-backdrops.js';
import { hasActiveMediaEdits, normalizeMediaEditSettings, parseMediaEditSettings, serializeMediaEditSettings } from '../shared/media-editor.js';

const FILTERS = [
  { name: 'Media', extensions: ['mp4', 'mov', 'webm', 'mkv', 'jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'mp3', 'wav', 'aac', 'flac', 'ogg'] },
];
const TYPE_BY_EXT = {
  '.mp4': 'video', '.mov': 'video', '.webm': 'video', '.mkv': 'video',
  '.jpg': 'image', '.jpeg': 'image', '.png': 'image', '.webp': 'image', '.gif': 'image', '.svg': 'image',
  '.mp3': 'audio', '.wav': 'audio', '.aac': 'audio', '.flac': 'audio', '.ogg': 'audio',
};
const THUMB_WIDTH = 480;

export const MEDIA_MIGRATIONS = [
  `
  CREATE TABLE media_assets (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    filename        TEXT NOT NULL,
    file_path       TEXT NOT NULL,
    media_type      TEXT NOT NULL CHECK (media_type IN ('image', 'video')),
    thumbnail_path  TEXT,
    uploaded_at     TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `,
];

/**
 * Adds audio to the library. SQLite cannot change a CHECK in place, so the table is copied, keeping every row.
 */
export const MEDIA_AUDIO_MIGRATIONS = [
  `
  CREATE TABLE media_assets_new (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    filename        TEXT NOT NULL,
    file_path       TEXT NOT NULL,
    media_type      TEXT NOT NULL CHECK (media_type IN ('image', 'video', 'audio')),
    thumbnail_path  TEXT,
    uploaded_at     TEXT NOT NULL DEFAULT (datetime('now'))
  );
  INSERT INTO media_assets_new (id, filename, file_path, media_type, thumbnail_path, uploaded_at)
    SELECT id, filename, file_path, media_type, thumbnail_path, uploaded_at FROM media_assets;
  DROP TABLE media_assets;
  ALTER TABLE media_assets_new RENAME TO media_assets;
  `,
];

/**
 * Folders for the library's left column. The liturgical seasons and Praise & Worship are built in; the operator can add more. An item sits
 * in at most one folder; deleting a folder only unfiles its items, the files stay in the library.
 */
export const MEDIA_FOLDER_MIGRATIONS = [
  `
  CREATE TABLE media_folders (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
    builtin     INTEGER NOT NULL DEFAULT 0,
    sort        INTEGER NOT NULL DEFAULT 0
  );
  INSERT INTO media_folders (name, builtin, sort) VALUES
    ('Advent', 1, 10), ('Lent', 1, 20), ('Ordinary Time', 1, 30), ('Feasts & Solemnities', 1, 40),
    ('Praise & Worship', 1, 50), ('Off-Plan Media', 1, 60);
  ALTER TABLE media_assets ADD COLUMN folder_id INTEGER REFERENCES media_folders(id) ON DELETE SET NULL;
  `,
];

/**
 * Non-destructive Media Studio edits (framing, colour grade, trim). NULL means the file is drawn as it is, which is every item from before
 * the Studio, so old libraries, folders and backups load unchanged. See shared/media-editor.js for the JSON shape.
 */
export const MEDIA_EDITOR_MIGRATIONS = [`ALTER TABLE media_assets ADD COLUMN edit_settings_json TEXT;`];

/**
 * The Christmas & Easter folder (a folder the operator already made under that name becomes the built-in one), and the record of which
 * built-in backdrops have been added, so one the parish deletes stays deleted.
 */
export const MEDIA_STARTER_MIGRATIONS = [
  `
  INSERT INTO media_folders (name, builtin, sort) VALUES ('Christmas & Easter', 1, 15)
    ON CONFLICT(name) DO UPDATE SET builtin = 1, sort = 15;
  CREATE TABLE media_starters (key TEXT PRIMARY KEY);
  `,
];

/** The date built-in backdrops carry: older than anything imported, so the parish's own media stays first. */
const STARTER_DATE = '2000-01-01 00:00:00';

/** The largest picture the Studio may save (a baked copy or a poster frame). A 4K PNG is well under this. */
export const MAX_EDIT_IMAGE_BYTES = 64 * 1024 * 1024;

/** The picture's format from its first bytes, or null when it is neither PNG nor JPEG. The renderer's word for it is not trusted. */
export function imageFormatOf(bytes) {
  if (!bytes || bytes.length < 4) return null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  return null;
}

/** Image bytes from IPC (a Uint8Array, an ArrayBuffer or a Buffer) as a Buffer, checked for size and format. */
function imageBuffer(data) {
  const buf = Buffer.isBuffer(data)
    ? data
    : data instanceof ArrayBuffer
      ? Buffer.from(data)
      : ArrayBuffer.isView(data)
        ? Buffer.from(data.buffer, data.byteOffset, data.byteLength)
        : null;
  if (!buf || buf.length === 0) throw new Error('The picture is empty.');
  if (buf.length > MAX_EDIT_IMAGE_BYTES) throw new Error('The picture is too large to save.');
  const format = imageFormatOf(buf);
  if (!format) throw new Error('Only PNG and JPEG pictures can be saved.');
  return { buf, format };
}

// Shown when an .mkv is imported and ffmpeg is not installed. Chromium cannot play Matroska, so the file needs converting.
export const MKV_NOTICE = 'For optimal projector playback, please convert .mkv files to .mp4.';

let ffmpegCheck = null;

/** The ffmpeg command that runs on this computer, or null when none is installed. Looked up once per session. */
export function findFfmpeg() {
  ffmpegCheck ??= (async () => {
    for (const cmd of [process.env.APCCMMA_FFMPEG, 'ffmpeg'].filter(Boolean)) {
      const works = await new Promise((resolve) => execFile(cmd, ['-version'], { windowsHide: true, timeout: 15_000 }, (err) => resolve(!err)));
      if (works) return cmd;
    }
    return null;
  })();
  return ffmpegCheck;
}

/**
 * Copies the video and audio into an MP4 without re-encoding, so it is quick and loses no quality. Subtitle and data
 * streams are left out, because MP4 cannot hold them.
 */
function remuxToMp4(ffmpeg, input, output) {
  return new Promise((resolve, reject) => {
    const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', input, '-map', '0:v:0', '-map', '0:a?', '-c', 'copy', '-movflags', '+faststart', output];
    const child = spawn(ffmpeg, args, { windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk).slice(-2000);
    });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(stderr.trim() || `ffmpeg exited with code ${code}`))));
  });
}

/**
 * Media library data access and import. Paths in the database are relative to the asset
 * folder (`media/…`, `thumbnails/…`). Thumbnailing is injected so the logic can be tested without a window.
 */
export function createMediaService(db, root, deps) {
  // makeImageThumbnail(file, src): `file` is the copy on disk, `src` its apcc-media URL, for formats the native decoder cannot read.
  const { showOpenDialog, makeImageThumbnail, captureVideoFrame, capturePoster, notify } = deps;
  const newRel = (folder, ext) => relPath(folder, `${randomUUID()}${ext}`);

  const q = {
    list: db.prepare(`
      SELECT id, filename, media_type AS mediaType, thumbnail_path AS thumbnailPath, uploaded_at AS uploadedAt, folder_id AS folderId,
             edit_settings_json AS editJson
      FROM media_assets ORDER BY uploaded_at DESC, id DESC`),
    one: db.prepare(`
      SELECT id, filename, media_type AS mediaType, thumbnail_path AS thumbnailPath, uploaded_at AS uploadedAt, folder_id AS folderId,
             edit_settings_json AS editJson
      FROM media_assets WHERE id = ?`),
    setEdit: db.prepare('UPDATE media_assets SET edit_settings_json = ? WHERE id = ?'),
    meta: db.prepare('SELECT filename, media_type AS mediaType, folder_id AS folderId FROM media_assets WHERE id = ?'),
    folders: db.prepare('SELECT id, name, builtin FROM media_folders ORDER BY sort, name COLLATE NOCASE'),
    folderById: db.prepare('SELECT id, builtin FROM media_folders WHERE id = ?'),
    folderByName: db.prepare('SELECT id FROM media_folders WHERE name = ? COLLATE NOCASE'),
    addFolder: db.prepare('INSERT INTO media_folders (name, sort) VALUES (?, (SELECT COALESCE(MAX(sort), 0) + 10 FROM media_folders))'),
    unfile: db.prepare('UPDATE media_assets SET folder_id = NULL WHERE folder_id = ?'),
    removeFolder: db.prepare('DELETE FROM media_folders WHERE id = ? AND builtin = 0'),
    setFolder: db.prepare('UPDATE media_assets SET folder_id = ? WHERE id = ?'),
    insert: db.prepare('INSERT INTO media_assets (filename, file_path, media_type) VALUES (?, ?, ?)'),
    setThumb: db.prepare('UPDATE media_assets SET thumbnail_path = ? WHERE id = ?'),
    byId: db.prepare('SELECT file_path AS filePath, thumbnail_path AS thumbnailPath FROM media_assets WHERE id = ?'),
    remove: db.prepare('DELETE FROM media_assets WHERE id = ?'),
    rename: db.prepare('UPDATE media_assets SET filename = ? WHERE id = ?'),
  };

  // The thumbnail address carries its file's name, so a new poster frame is a new address and no window shows a cached old one.
  const thumbVersion = (rel) => path.basename(rel, path.extname(rel)).slice(0, 8);
  const toAsset = ({ thumbnailPath, editJson, ...row }) => {
    const edit = parseMediaEditSettings(editJson);
    return {
      ...row,
      src: `${MEDIA_SCHEME}://media/${row.id}`,
      thumbSrc: thumbnailPath ? `${MEDIA_SCHEME}://thumb/${row.id}?v=${thumbVersion(thumbnailPath)}` : null,
      edit,
      edited: hasActiveMediaEdits(edit),
    };
  };
  const assetById = (id) => {
    const row = q.one.get(id);
    return row ? toAsset(row) : null;
  };

  /**
   * Converts an .mkv to an .mp4 beside it, in the background. The MP4 becomes a new library item, and the original stays.
   * Nothing waits for this: the import has already finished, and the window is told when the MP4 is ready.
   */
  const startRemux = (sourceRel, sourceName) => {
    findFfmpeg()
      .then(async (ffmpeg) => {
        if (!ffmpeg) return;
        const rel = newRel('media', '.mp4');
        const out = resolveAsset(root, rel);
        try {
          await remuxToMp4(ffmpeg, resolveAsset(root, sourceRel), out);
        } catch (err) {
          console.warn(`[media] Could not convert ${sourceName} to MP4: ${err.message}`);
          await fs.promises.rm(out, { force: true });
          notify?.('remux-failed', sourceName);
          return;
        }
        const id = Number(q.insert.run(`${path.basename(sourceName, path.extname(sourceName))}.mp4`, rel, 'video').lastInsertRowid);
        const src = `${MEDIA_SCHEME}://media/${id}`;
        const jpeg = (await captureVideoFrame(src).catch(() => null)) ?? (await capturePoster().catch(() => null));
        if (jpeg) {
          const thumbRel = newRel('thumbnails', '.jpg');
          await fs.promises.writeFile(resolveAsset(root, thumbRel), jpeg);
          q.setThumb.run(thumbRel, id);
        }
        notify?.('changed', sourceName);
      })
      .catch((err) => console.warn(`[media] Background conversion failed: ${err.message}`));
  };

  return {
    list() {
      return q.list.all().map(toAsset);
    },

    /**
     * Adds each built-in liturgical backdrop that has not been added before, filed in its season folder. Resolves to how many were added.
     * Their cards need no thumbnail: a picture without one shows the file itself. A card that still has an earlier build's name takes the
     * current one; a name the parish typed is left as it is.
     */
    seedStarterBackdrops() {
      const seen = db.prepare('SELECT 1 FROM media_starters WHERE key = ?');
      const mark = db.prepare('INSERT INTO media_starters (key) VALUES (?)');
      const add = db.prepare("INSERT INTO media_assets (filename, file_path, media_type, uploaded_at, folder_id) VALUES (?, ?, 'image', ?, ?)");
      const retitle = db.prepare('UPDATE media_assets SET filename = ? WHERE file_path = ? AND filename = ?');
      let added = 0;
      for (const backdrop of LITURGICAL_BACKDROPS) {
        const rel = relPath('media', backdrop.file);
        if (seen.get(backdrop.key)) {
          if (backdrop.legacyName) retitle.run(backdrop.name, rel, backdrop.legacyName);
          continue;
        }
        const dest = resolveAsset(root, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, backdrop.svg);
        add.run(backdrop.name, rel, STARTER_DATE, q.folderByName.get(backdrop.folder)?.id ?? null);
        mark.run(backdrop.key);
        added += 1;
      }
      return added;
    },

    /**
     * Copies the chosen files in and thumbnails each one. A failed thumbnail never blocks the import. `paths` are files dropped on the
     * window; without them the file picker opens. `folderId` files each new item in that folder.
     */
    async importMedia(win, paths = null, folderId = null) {
      let sources;
      if (Array.isArray(paths)) {
        sources = paths.filter((p) => typeof p === 'string' && path.isAbsolute(p));
      } else {
        const picked = await showOpenDialog(win, { title: 'Import media', properties: ['openFiles', 'multiSelections'], filters: FILTERS });
        sources = picked.canceled ? [] : picked.filePaths;
      }
      if (sources.length === 0) return { imported: 0, failed: [] };
      const folder = folderId !== null && q.folderById.get(folderId) ? folderId : null;

      const failed = [];
      let imported = 0;
      let needsConverter = false;
      for (const source of sources) {
        const name = path.basename(source);
        const ext = path.extname(source).toLowerCase();
        const mediaType = TYPE_BY_EXT[ext];
        if (!mediaType) {
          failed.push(name);
          continue;
        }

        const rel = newRel('media', ext);
        const dest = resolveAsset(root, rel);
        try {
          await fs.promises.copyFile(source, dest);
          const id = Number(q.insert.run(name, rel, mediaType).lastInsertRowid);
          if (folder !== null) q.setFolder.run(folder, id);
          imported += 1;
          const src = `${MEDIA_SCHEME}://media/${id}`;
          let jpeg = null;
          if (mediaType === 'video') {
            // A video always imports. If its frame cannot be read (a codec the app cannot decode, for example), a dark poster
            // stands in, and the import is not reported as a problem.
            jpeg = await captureVideoFrame(src).catch(() => null);
            jpeg ??= await capturePoster().catch(() => null);
          } else if (mediaType === 'image') {
            try {
              jpeg = await makeImageThumbnail(dest, src);
            } catch {
              failed.push(`${name} (no thumbnail)`);
            }
          }
          if (jpeg) {
            const thumbRel = newRel('thumbnails', '.jpg');
            await fs.promises.writeFile(resolveAsset(root, thumbRel), jpeg);
            q.setThumb.run(thumbRel, id);
          }
          // An .mkv converts in the background when ffmpeg is installed. Without it, the operator is told once.
          if (ext === '.mkv') {
            if (await findFfmpeg()) startRemux(rel, name);
            else needsConverter = true;
          }
        } catch {
          await fs.promises.rm(dest, { force: true });
          failed.push(name);
        }
      }
      return { imported, failed, notice: needsConverter ? MKV_NOTICE : null };
    },

    deleteMedia(id) {
      const row = q.byId.get(id);
      if (!row) return false;
      // The files go first. If one cannot be removed, the row stays, so the library still lists a file that is on disk.
      for (const rel of [row.filePath, row.thumbnailPath]) {
        const file = rel ? resolveAsset(root, rel) : null;
        if (file) fs.rmSync(file, { force: true });
      }
      q.remove.run(id);
      return true;
    },

    /** Renames the library item. The file on disk keeps its name, so only the label changes. */
    renameMedia(id, name) {
      const clean = String(name ?? '').trim();
      if (!clean || clean.length > 200) throw new Error('Name must be 1 to 200 characters.');
      if (q.rename.run(clean, id).changes === 0) throw new Error('That file is no longer in the library.');
      return true;
    },

    listFolders() {
      return q.folders.all().map((f) => ({ id: f.id, name: f.name, builtin: f.builtin === 1 }));
    },

    createFolder(name) {
      const clean = String(name ?? '').trim();
      if (!clean || clean.length > 80) throw new Error('Folder name must be 1 to 80 characters.');
      if (q.folderByName.get(clean)) throw new Error(`There is already a folder called "${clean}".`);
      return Number(q.addFolder.run(clean).lastInsertRowid);
    },

    /** Only folders the operator made can be deleted. Their items stay in the library, unfiled. */
    deleteFolder(id) {
      const folder = q.folderById.get(id);
      if (!folder) return false;
      if (folder.builtin) throw new Error('Built-in folders cannot be deleted.');
      // Items are unfiled first, so a failure part-way leaves them in the library with no folder, never pointing at a missing one.
      q.unfile.run(id);
      q.removeFolder.run(id);
      return true;
    },

    /** Files an item in a folder, or unfiles it when `folderId` is null. Only the item's folder changes. */
    moveToFolder(id, folderId) {
      if (folderId !== null && !q.folderById.get(folderId)) throw new Error('That folder no longer exists.');
      if (q.setFolder.run(folderId, id).changes === 0) throw new Error('That file is no longer in the library.');
      return true;
    },

    /** Opens the folder that holds the file, with the file selected. */
    revealMedia(id) {
      const row = q.byId.get(id);
      const file = row ? resolveAsset(root, row.filePath) : null;
      if (!file || !fs.existsSync(file)) throw new Error('That file is missing from the media folder.');
      shell.showItemInFolder(file);
      return true;
    },

    /** One item as the library lists it, or null. */
    get(id) {
      return assetById(id);
    },

    /**
     * Stores the Studio's non-destructive edits. They are normalised first, and settings that change nothing store NULL, so "Reset All"
     * returns the item to exactly how it was. The file is never touched. Resolves to the updated item.
     */
    saveEditSettings(id, settings) {
      if (!q.byId.get(id)) throw new Error('That file is no longer in the library.');
      q.setEdit.run(serializeMediaEditSettings(normalizeMediaEditSettings(settings)), id);
      return assetById(id);
    },

    /** Replaces the item's library thumbnail with a picture (a poster frame the operator chose). The old thumbnail file is removed. */
    async updateThumbnail(id, data) {
      const row = q.byId.get(id);
      if (!row) throw new Error('That file is no longer in the library.');
      const { buf, format } = imageBuffer(data);
      const rel = newRel('thumbnails', format === 'png' ? '.png' : '.jpg');
      await fs.promises.writeFile(resolveAsset(root, rel), buf);
      q.setThumb.run(rel, id);
      if (row.thumbnailPath && row.thumbnailPath !== rel) {
        const old = resolveAsset(root, row.thumbnailPath);
        if (old) await fs.promises.rm(old, { force: true }).catch(() => undefined);
      }
      return assetById(id);
    },

    /**
     * Saves a baked picture (the Studio's "Save as New Copy") as a new still image in the same folder as the item it came from. The original
     * item and its file are left exactly as they were. Resolves to the new item.
     */
    async saveEditedCopy(id, data, name) {
      const source = q.meta.get(id);
      if (!source) throw new Error('That file is no longer in the library.');
      const { buf, format } = imageBuffer(data);
      const ext = format === 'png' ? '.png' : '.jpg';
      const base = path.basename(source.filename, path.extname(source.filename));
      const wanted = String(name ?? '').trim();
      const label = (wanted || `${base} (edited)${ext}`).slice(0, 200);
      const rel = newRel('media', ext);
      const dest = resolveAsset(root, rel);
      await fs.promises.writeFile(dest, buf);
      let newId;
      try {
        newId = Number(q.insert.run(label, rel, 'image').lastInsertRowid);
      } catch (err) {
        await fs.promises.rm(dest, { force: true });
        throw err;
      }
      if (source.folderId !== null) q.setFolder.run(source.folderId, newId);
      try {
        const jpeg = await makeImageThumbnail?.(dest, `${MEDIA_SCHEME}://media/${newId}`);
        if (jpeg) {
          const thumbRel = newRel('thumbnails', '.jpg');
          await fs.promises.writeFile(resolveAsset(root, thumbRel), jpeg);
          q.setThumb.run(thumbRel, newId);
        }
      } catch {
        // The copy is saved; the card falls back to the picture itself.
      }
      return assetById(newId);
    },

    /** Relative paths for the protocol. The protocol resolves them against the open database's folder. */
    filePath(id) {
      return q.byId.get(id)?.filePath ?? null;
    },

    thumbPath(id) {
      return q.byId.get(id)?.thumbnailPath ?? null;
    },
  };
}

/** Registers `media:*` IPC, the `apcc-media://media|thumb` routes, and the thumbnailer. */
/**
 * Waits until the file can be opened for writing again. Windows keeps a file locked while the projector is still showing
 * it, so a delete that comes straight after a background clear waits here for the renderer to let go.
 */
async function waitForFileRelease(file) {
  const deadline = Date.now() + 5000;
  for (;;) {
    try {
      fs.closeSync(fs.openSync(file, 'r+'));
      return;
    } catch (err) {
      if (err.code !== 'EBUSY' && err.code !== 'EPERM') return;
      if (Date.now() > deadline) throw new Error('This file is still open on the projector. Try again in a moment.');
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
}

/**
 * Deletes a library item. A file on the projector is cleared first, so the screen lets go of it, and the delete then waits for the file to
 * be free. The database holds a path relative to the asset folder; the wait needs the real file.
 */
export async function deleteMediaWhenFree(service, root, id, { releaseBackground, waitForRelease = waitForFileRelease } = {}) {
  if (releaseBackground?.(`${MEDIA_SCHEME}://media/${id}`)) {
    const rel = service.filePath(id);
    const file = rel ? resolveAsset(root, rel) : null;
    if (file) await waitForRelease(file);
  }
  return service.deleteMedia(id);
}

/**
 * Registers `media:*` IPC. `releaseBackground(url)` is supplied by the main process: it clears the background layer when it
 * shows the file at `url`, and returns true when it did.
 */
export function setupMedia(db, { loadRoute, preload, releaseBackground, restyleBackground }) {
  const root = getAssetRoot();

  const thumbnailer = createVideoThumbnailer({ loadRoute, preload });
  const service = createMediaService(db, root, {
    showOpenDialog: (win, options) => (win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options)),
    // PNG and JPEG decode natively. WebP does not, so the hidden renderer (which uses Chromium's decoder) draws it instead.
    makeImageThumbnail: async (file, src) => {
      const image = nativeImage.createFromPath(file);
      if (!image.isEmpty()) return image.resize({ width: THUMB_WIDTH }).toJPEG(82);
      return thumbnailer.capture(src, 'image');
    },
    captureVideoFrame: (src) => thumbnailer.capture(src, 'video'),
    capturePoster: () => thumbnailer.capture('', 'poster'),
    notify: (kind, name) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.send('media:event', { kind, name });
      }
    },
  });

  // A backdrop that cannot be written is only missing from the library; it never stops the app from starting.
  try {
    service.seedStarterBackdrops();
  } catch (err) {
    console.warn(`[media] Could not add the built-in backdrops: ${err.message}`);
  }

  registerMediaRoute('media', (name) => service.filePath(Number(name)));
  registerMediaRoute('thumb', (name) => service.thumbPath(Number(name)));

  const handle = (channel, fn) =>
    ipcMain.handle(`media:${channel}`, (event, ...args) => fn(BrowserWindow.fromWebContents(event.sender), ...args));
  handle('list', () => service.list());
  const folderArg = (folderId) => (folderId === null || folderId === undefined ? null : Number(folderId));
  handle('import', (win, folderId) => service.importMedia(win, null, folderArg(folderId)));
  handle('importPaths', (win, paths, folderId) => service.importMedia(win, Array.isArray(paths) ? paths : [], folderArg(folderId)));
  handle('delete', (_win, id) => deleteMediaWhenFree(service, root, Number(id), { releaseBackground }));
  handle('rename', (_win, id, name) => service.renameMedia(Number(id), name));
  handle('reveal', (_win, id) => service.revealMedia(Number(id)));
  handle('folders', () => service.listFolders());
  handle('createFolder', (_win, name) => service.createFolder(name));
  handle('deleteFolder', (_win, id) => service.deleteFolder(Number(id)));
  handle('moveToFolder', (_win, id, folderId) => service.moveToFolder(Number(id), folderId === null ? null : Number(folderId)));

  // Media Studio. Saved edits reach a staged or live background at once (restyleBackground), and every window reloads its library.
  const changed = () => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('media:event', { kind: 'changed' });
    }
  };
  ipcMain.handle('media:save-edit-settings', (_event, id, settings) => {
    const asset = service.saveEditSettings(Number(id), settings);
    restyleBackground?.(asset.src, asset.edited ? asset.edit : null);
    changed();
    return asset;
  });
  ipcMain.handle('media:update-thumbnail', async (_event, id, bytes) => {
    const asset = await service.updateThumbnail(Number(id), bytes);
    changed();
    return asset;
  });
  ipcMain.handle('media:save-edited-copy', async (_event, id, bytes, name) => {
    const asset = await service.saveEditedCopy(Number(id), bytes, name);
    changed();
    return asset;
  });

  return { close: () => thumbnailer.dispose() };
}

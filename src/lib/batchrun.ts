// The app's one batch, at module level so switching views never stops it.
import { batchFolderName, createBatch, hasRoom } from './batch';
import { brollRows, prepareVideo } from './prepare';
import { clipHits } from './meaning';
import { renders } from './renderqueue';
import { deleteProject, listFolders, saveFolder, saveProject, storageInfo } from './db';

export const batch = createBatch({
  prepare: async (file, o) => (await prepareVideo(file, { ...o, fit: true })).p,
  rows: brollRows, hits: clipHits,
  folder: async () => {
    try {
      const id = crypto.randomUUID(), names = (await listFolders()).map((f) => f.name);
      await saveFolder({ id, name: batchFolderName(new Date(), names), created: Date.now() });
      return id;
    } catch { return null; } // the video matters more than its folder
  },
  room: async (file) => hasRoom([file.size], await storageInfo()),
  idle: (signal) => new Promise<void>((ok, no) => {
    const check = () => { if (signal.aborted || !renders.busy()) { off(); signal.removeEventListener('abort', check); if (signal.aborted) no(signal.reason); else ok(); } };
    const off = renders.subscribe(check);
    signal.addEventListener('abort', check);
    check();
  }),
  save: async (p) => { await saveProject(p, { keepOthers: true }); },
  drop: deleteProject,
});

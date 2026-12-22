import { get, put, BlobPreconditionFailedError } from '@vercel/blob';
import { handleLogin, type LockStore } from '../src/lib/session.js'; // .js: see stock.ts

// Preview and live share the admin login and this store: a lock on one must not shut the other.
const path = (key: string) => `login/${process.env.VERCEL_ENV ?? 'local'}/${key}.json`;
/** Wrong guesses, in the project's private Blob store: every server instance sees the same count. */
const store: LockStore = {
  async read(key) {
    const r = await get(path(key), { access: 'private', useCache: false });
    return r?.statusCode === 200 ? { at: await new Response(r.stream).json(), tag: r.blob.etag } : null;
  },
  async write(key, at, tag) {
    try {
      await put(path(key), JSON.stringify(at), { access: 'private', contentType: 'application/json', ttlDays: 2, ...(tag ? { ifMatch: tag } : { allowOverwrite: false }) });
      return true;
    } catch (e) {
      if (e instanceof BlobPreconditionFailedError || /already exists/i.test(String(e))) return false; // another guess got in first
      throw e;
    }
  },
};
const run = (req: Request) => handleLogin(req, process.env, store);
export { run as GET, run as POST, run as DELETE };

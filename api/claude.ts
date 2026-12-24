import { get, put, BlobPreconditionFailedError } from '@vercel/blob';
import { blobStore } from '../server/claudeblob.js'; // .js: see stock.ts
import { SCHEMA } from '../src/lib/claudeschema.js';
import { handleClaude } from '../src/lib/claudeserver.js';
import { signedIn } from '../src/lib/session.js';

const store = blobStore({
  async read(path) {
    const r = await get(path, { access: 'private', useCache: false });
    return r?.statusCode === 200 ? { text: await new Response(r.stream).text(), tag: r.blob.etag } : null;
  },
  async write(path, text, tag) {
    try { await put(path, text, { access: 'private', contentType: 'application/json', ...(tag ? { ifMatch: tag, allowOverwrite: true } : { allowOverwrite: false }) }); return true; }
    catch (e) { if (e instanceof BlobPreconditionFailedError || /already exists/i.test(String(e))) return false; throw e; } // someone else wrote first
  },
});
const run = (req: Request) => handleClaude(req, process.env, store, { signedIn, schema: SCHEMA });
export { run as GET, run as POST, run as PUT };

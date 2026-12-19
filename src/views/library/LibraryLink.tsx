import { useState } from 'react';
import type { LibRow } from '../../lib/libindex';
import { connectLink, connectDrive, forgetLink, googleReady, hasLink } from '../../lib/drive';

/** Connect a B-roll library: paste a Drive folder link, or Google sign-in where the site has it. */
export default function LibraryLink({ busy, onRows }: { busy: boolean; onRows: (rows: LibRow[]) => void }) {
  const [link, setLink] = useState('');
  const [reading, setReading] = useState(false);
  const [err, setErr] = useState('');
  const connect = async (read: () => Promise<LibRow[]>) => {
    setErr(''); setReading(true);
    try { onRows(await read()); setLink(''); } catch (e) { setErr((e as Error).message); }
    setReading(false);
  };
  return (
    <div className="card" style={{ maxWidth: 720, margin: '10px 0' }}>
      <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); void connect(() => connectLink(link)); }}>
        <input className="input" style={{ flex: 1, minWidth: 0 }} aria-label="Google Drive folder link" placeholder="Paste a Google Drive folder link" value={link} onChange={(e) => setLink(e.target.value)} />
        <button className="btn btn-o btn-sm" disabled={reading || !link.trim()}>{reading ? 'Reading folder…' : 'Connect'}</button>
        {hasLink() && <button type="button" className="btn btn-g btn-sm" disabled={reading} onClick={() => void connect(forgetLink)}>Back to the Agentix library</button>}
        {googleReady && <button type="button" className="btn btn-g btn-sm" onClick={async () => setErr((await connectDrive(busy)) ?? '')}>Connect Drive</button>}
      </form>
      <div className="note" style={{ marginTop: 8 }}>In Drive: Share → General access → "Anyone with the link" → Copy link. Clips inside subfolders are included. Clear file names match best, like woman-typing-laptop.mp4.</div>
      {err && <div className="err" role="alert">{err}</div>}
    </div>
  );
}

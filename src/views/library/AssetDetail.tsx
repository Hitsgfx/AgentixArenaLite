import { useEffect, useRef, useState } from 'react';
import type { LibRow } from '../../lib/libindex';
import { useAction, useBlocked, type LibRowLike } from '../../lib/libuse';
import { DRIVE_COPY } from '../../lib/drivecore';
import { fetchAsset, connectDrive, DriveError } from '../../lib/drive';
import { signOutNeedsConfirm } from '../../lib/route';

const LABEL = { broll: 'Use on shot', music: 'Set as music', sfx: 'Add at playhead', bg: 'Use as background', canvas: 'Use as background', download: 'Download', open: 'Open in Drive' } as const;
const mb = (n: number | null) => (n == null ? '' : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
const secs = (n: number | null) => (n == null ? '' : `${Math.floor(n / 60)}:${String(Math.round(n % 60)).padStart(2, '0')}`);

interface Props { row: LibRow; stage: string; exporting: boolean; pick?: { shot: string } | null; onUseAsset: (row: LibRowLike, blob: Blob, shot?: string) => void; onClose: () => void }

export default function AssetDetail({ row, stage, exporting, pick, onUseAsset, onClose }: Props) {
  const [p, setP] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const [expired, setExpired] = useState(false);
  const ac = useRef<AbortController | null>(null);
  useEffect(() => { setP(null); setErr(''); setExpired(false); return () => ac.current?.abort(); }, [row.id]);

  const action = useAction(row.tab, true);
  const blocked = action === 'open' ? null : useBlocked(stage);
  const drive = `https://drive.google.com/file/d/${row.id}/view`;

  const use = async () => {
    setErr(''); setExpired(false); setP(0);
    const c = ac.current = new AbortController();
    try {
      const blob = await fetchAsset(row.id, { signal: c.signal, onProgress: setP });
      setP(null);
      onUseAsset(row, blob, pick?.shot);
    } catch (e) {
      setP(null);
      if (c.signal.aborted) return;
      if (e instanceof DriveError && e.state === 'expired') setExpired(true);
      else setErr("Couldn't download that file. Try again.");
    }
  };
  const info = [row.subject, row.mood, row.orientation, secs(row.duration_s), mb(row.size), row.bpm ? `${row.bpm} BPM` : ''].filter(Boolean);

  return (
    <div className="ldetail">
      <div className="ldetail-h"><b title={row.name}>{row.name}</b><button className="btn btn-g btn-sm" onClick={onClose}>Close</button></div>
      <div className="note">{info.join(' · ')}</div>
      <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
        {action === 'open'
          ? <a className="btn btn-o btn-sm" href={drive} target="_blank" rel="noopener noreferrer">{LABEL.open}</a>
          : <button className="btn btn-o btn-sm" disabled={!!blocked || p !== null} title={blocked ?? undefined} onClick={use}>{LABEL[action]}</button>}
        {action !== 'open' && <a className="btn btn-g btn-sm" href={drive} target="_blank" rel="noopener noreferrer">Open in Drive</a>}
      </div>
      {blocked && <div className="note">{blocked}</div>}
      {p !== null && (
        <div><div className="bar"><i style={{ width: `${Math.round(p * 100)}%` }} /></div>
          <button className="btn btn-g btn-sm" style={{ marginTop: 6 }} onClick={() => ac.current?.abort()}>Cancel</button></div>
      )}
      {err && <div className="note">{err}</div>}
      {expired && <div className="note">{DRIVE_COPY.expired} <button className="btn btn-g btn-sm" onClick={() => connectDrive(signOutNeedsConfirm(stage, exporting))}>Reconnect</button></div>}
    </div>
  );
}

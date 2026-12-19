import { useEffect, useSyncExternalStore } from 'react';
import { getRatings, loadRatings, onRatings, rate, VERDICTS, type Ratings } from '../lib/taste';

let asked = false; // one read for the whole page, however many cards show a rating
export function useRatings(): Ratings {
  useEffect(() => { if (!asked) { asked = true; void loadRatings(); } }, []);
  return useSyncExternalStore(onRatings, getRatings);
}

/** Keep / Maybe / Drop on one template; pressing the chosen one again clears it. */
export default function Rate({ id, name, onError }: { id: string; name: string; onError: (m: string) => void }) {
  const cur = useRatings()[id];
  return (
    <div className="seg small rate" role="group" aria-label={`Rate ${name}`}>
      {VERDICTS.map((v) => (
        <button key={v.id} type="button" className={cur === v.id ? 'on' : ''} aria-pressed={cur === v.id} title={v.hint}
          onClick={() => { rate(id, cur === v.id ? undefined : v.id).catch(() => onError("Couldn't save your rating in this browser.")); }}>{v.name}</button>
      ))}
    </div>
  );
}

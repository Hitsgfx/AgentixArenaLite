import { useState } from 'react';
import { signIn, type ProUser } from '../../lib/auth';

export default function ProLogin({ onUser }: { onUser: (u: ProUser) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBusy(true); setErr('');
    const r = await signIn(username, password);
    setBusy(false);
    if ('error' in r) { setErr(r.error); setPassword(''); } else onUser(r.user);
  };

  return (
    <div className="login">
      <form className="login-form" onSubmit={submit}>
        <div className="brand">
          <img className="brand-emblem" src="/brand/emblem.png" alt="" width={34} height={26} />
          <span className="brand-name">ΛGENTIX ΛRENΛ</span>
        </div>
        <h1>Admin login</h1>
        <label className="field" htmlFor="login-user">Username
          <input id="login-user" className="input" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus required value={username} onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label className="field" htmlFor="login-pass">Password
          <input id="login-pass" className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {err && <div className="err" role="alert">{err}</div>}
        <button type="submit" className="btn btn-lg btn-o w100" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </div>
  );
}

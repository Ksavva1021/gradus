import { useState } from 'react';

/** NIST SP 800-63B-4: 15 characters when the password is the only thing protecting the account, and no rules about symbols. */
export const MIN = 15;

/** Is it in a known leak? Only the first 5 characters of its hash leave the phone, so the service can't tell which password was checked. */
export async function leaked(pw: string, ask: typeof fetch = fetch): Promise<boolean> {
  try {
    const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(pw)))].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    const r = await ask(`https://api.pwnedpasswords.com/range/${sha.slice(0, 5)}`, { signal: AbortSignal.timeout(5000), referrerPolicy: 'no-referrer', credentials: 'omit' });
    return r.ok && (await r.text()).split('\n').some((l) => { const [rest, n] = l.trim().split(':'); return rest === sha.slice(5) && Number(n) > 0; });
  } catch { return false; } // the check being down shouldn't stop anyone from changing a password
}

/** What's wrong with a new password, or null when it's fine. */
export async function problem(pw: string, ask?: typeof fetch): Promise<string | null> {
  if ([...pw].length < MIN) return `Use at least ${MIN} characters.`;
  return (await leaked(pw, ask)) ? 'That password has appeared in a data leak, so attackers will try it. Choose another.' : null;
}

export function NewPassword({ value, set }: { value: string; set: (v: string) => void }) {
  const [show, setShow] = useState(false);
  return <><label>New password ({MIN} characters or more)<input type={show ? 'text' : 'password'} autoComplete="new-password" autoCapitalize="none" spellCheck={false} required value={value} onChange={(e) => set(e.target.value)} /></label>
    <p className="muted small">Let your phone make one, or use four or five random words.</p>
    <button type="button" className="quiet" aria-pressed={show} onClick={() => setShow(!show)}>{show ? 'Hide password' : 'Show password'}</button></>;
}

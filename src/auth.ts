import { createClient } from '@supabase/supabase-js';

// Read before the client starts, because it clears the address bar.
const link = new URLSearchParams(location.hash.slice(1));
const CHOOSING = 'gradus-choosing';
/** Someone who came in with an emailed code or link must choose a password first, also after closing and reopening the app. */
export const mustChoose = (on: boolean) => { if (on) localStorage.setItem(CHOOSING, '1'); else localStorage.removeItem(CHOOSING); };
if (['invite', 'recovery'].includes(link.get('type') ?? '') && link.has('access_token')) mustChoose(true);
export const arrivedToSetPassword = localStorage.getItem(CHOOSING) === '1';
export const linkError = link.get('error_description');

// The name the library uses by default, so existing logins carry on.
const TOKEN = `sb-${new URL(import.meta.env.VITE_SUPABASE_URL).hostname.split('.')[0]}-auth-token`;
export const sb = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY, { auth: { storageKey: TOKEN } });

/** False once the server has ended this login, for example because the password was changed on another device. Being offline doesn't count. */
export const hasSession = () => localStorage.getItem(TOKEN) !== null;
export let leaving = false;
export async function logOut(scope: 'local' | 'global') {
  leaving = true;
  // Offline the library would keep retrying for half a minute, so just forget the login here.
  if (!navigator.onLine) { localStorage.removeItem(TOKEN); leaving = false; return; }
  try { await sb.auth.signOut({ scope }); } finally { localStorage.removeItem(TOKEN); leaving = false; } // without a connection the library would keep the login
}

// Remembered on this device so the app opens without a connection, even after the login token has expired.
const KEY = 'gradus-user';
export type User = { id: string; email: string };
export const lastUser = (): User | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; } };
export const remember = (u: User | null) => { if (u) localStorage.setItem(KEY, JSON.stringify(u)); else localStorage.removeItem(KEY); };

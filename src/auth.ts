import { createClient } from '@supabase/supabase-js';

// Read before the client starts, because it clears the address bar.
const link = new URLSearchParams(location.hash.slice(1));
export const arrivedToSetPassword = ['invite', 'recovery'].includes(link.get('type') ?? '');
export const linkError = link.get('error_description');

export const sb = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY);

// Remembered on this device so the app opens without a connection, even after the login token has expired.
const KEY = 'gradus-user';
export type User = { id: string; email: string };
export const lastUser = (): User | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; } };
export const remember = (u: User | null) => { if (u) localStorage.setItem(KEY, JSON.stringify(u)); else localStorage.removeItem(KEY); };

import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { problem } from '../src/password';

test('new passwords: long enough, not leaked, and the password itself is never sent', async () => {
  const sent: string[] = [], bad = 'correct horse battery staple', sha = createHash('sha1').update(bad).digest('hex').toUpperCase();
  const ask = (async (u: string) => { sent.push(String(u)); return new Response(`0018A45C4D1DEF81644B54AB7F969B88D65:3\r\n${sha.slice(5)}:912\r\n`); }) as unknown as typeof fetch;
  expect(await problem('short-one', ask)).toMatch(/15 characters/); expect(sent).toEqual([]);
  expect(await problem(bad, ask)).toMatch(/leak/);
  expect(sent).toEqual([`https://api.pwnedpasswords.com/range/${sha.slice(0, 5)}`]);
  expect(await problem('violet-ladder-sings-quietly', ask)).toBeNull();
  // padding entries have a count of zero, and a service that is down doesn't block anyone
  expect(await problem(bad, (async () => new Response(`${sha.slice(5)}:0`)) as unknown as typeof fetch)).toBeNull();
  expect(await problem(bad, (async () => { throw new Error('down'); }) as unknown as typeof fetch)).toBeNull();
});

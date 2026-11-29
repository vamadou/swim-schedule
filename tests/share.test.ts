import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePages } from '../src/parser/parse';
import { ShareError, parseShareLink, seal, shareLink, toBase64, unseal } from '../src/share';
import { layout } from './layout';

const meet = parsePages(layout(readFileSync(new URL('./fixtures/fr-heats.txt', import.meta.url), 'utf8')), { fileName: 'programme.pdf', now: 1 });

describe('sharing a meet', () => {
  it('gives back the same meet to whoever has the link', async () => {
    const { ref, bytes } = await seal(meet);
    const link = shareLink(ref, 'https://example.org/app/');
    expect(link).toMatch(/^https:\/\/example\.org\/app\/#s=[A-Za-z0-9]{12}\.[A-Za-z0-9_-]{22}$/);
    const opened = await unseal(bytes, parseShareLink(link)!.key);
    expect(opened.title).toBe(meet.title);
    expect(opened.events).toEqual(meet.events);
    expect(opened.id).toBe(meet.id);
  });

  it('does not reveal the names of the sharer’s files', async () => {
    const { ref, bytes } = await seal(meet);
    expect((await unseal(bytes, ref.key)).sourceFiles).toEqual([]);
  });

  it('stores nothing readable without the key', async () => {
    const { bytes } = await seal(meet);
    const stored = new TextDecoder('latin1').decode(bytes) + toBase64(bytes);
    for (const word of ['Castors', 'DUPONT', 'Namur', 'Brasse']) expect(stored).not.toContain(word);
  });

  it('is much smaller than the meet itself', async () => {
    const { bytes } = await seal(meet);
    expect(bytes.length).toBeLessThan(JSON.stringify(meet).length / 2);
  });

  it('refuses a wrong key or a damaged file', async () => {
    const { bytes } = await seal(meet);
    const other = (await seal(meet)).ref.key;
    await expect(unseal(bytes, other)).rejects.toMatchObject({ code: 'key' });
    const damaged = bytes.slice();
    damaged[damaged.length - 1] ^= 1;
    const { ref } = await seal(meet);
    await expect(unseal(damaged, ref.key)).rejects.toBeInstanceOf(ShareError);
    await expect(unseal(new Uint8Array([1, 2, 3]), ref.key)).rejects.toMatchObject({ code: 'invalid' });
  });

  it('uses a new file name and a new key every time', async () => {
    const [a, b] = [await seal(meet), await seal(meet)];
    expect(a.ref.id).not.toBe(b.ref.id);
    expect(a.ref.key).not.toBe(b.ref.key);
  });
});

describe('reading a share link', () => {
  const ref = { id: 'Ab3dEf9hJkLm', key: 'kLmNoPqRsTuVwXyZ01-_45' };

  it('accepts the full link, its fragment or the bare reference', () => {
    expect(parseShareLink(`https://vamadou.github.io/swim-schedule/#s=${ref.id}.${ref.key}`)).toEqual(ref);
    expect(parseShareLink(`  #s=${ref.id}.${ref.key}\n`)).toEqual(ref);
    expect(parseShareLink(`${ref.id}.${ref.key}`)).toEqual(ref);
  });

  it('rejects anything else', () => {
    expect(parseShareLink('https://vamadou.github.io/swim-schedule/')).toBeUndefined();
    expect(parseShareLink('#s=short.key')).toBeUndefined();
    expect(parseShareLink('')).toBeUndefined();
  });
});

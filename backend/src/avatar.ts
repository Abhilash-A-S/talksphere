import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp = require('sharp');

const designs = {
  moon: { label: 'Arjun', background: '#3d2860', color: '#d9afff', path: 'M126 37a59 59 0 1 0 27 101 52 52 0 0 1-27-101Z' },
  leaf: { label: 'Mira', background: '#164a42', color: '#92e4bb', path: 'M151 41C89 44 46 78 53 123c22-18 42-28 65-36-29 16-49 37-65 62l9 8 24-30c44 13 75-21 65-86Z' },
  sun: { label: 'Nia', background: '#643544', color: '#ffc09d', path: 'M100 32l12 26 27-9-3 29 28 10-21 20 15 25-29 2-2 29-25-15-20 21-11-27-29 3 9-27-26-12 24-16-7-28 28 5 6-28Z' },
  wave: { label: 'Rohan', background: '#263e67', color: '#a0d9ff', path: 'M39 111c25-1 26-44 65-44 21 0 41 11 52 28-27-11-43-2-43 13 0 17 22 29 47 19-11 14-26 22-49 22-26 0-40-21-54-21-7 0-13 2-18 5Z' },
} as const;

const moods = ['Happy', 'Sad', 'Excited', 'Calm', 'Surprised', 'Confident', 'Shy', 'Thoughtful', 'Playful', 'Sleepy'] as const;
const groups = ['male', 'female'] as const;

export const avatarOptions = groups.flatMap(group => moods.map(label => {
  const id = group + '-' + label.toLowerCase();
  return { id, label, group, url: '/api/profile/avatars/' + id };
}));
const avatarPaths = new Map(avatarOptions.map(option => [option.id, option.url]));

export function avatarUrl(id: string | undefined) {
  if (!id) return undefined;
  return avatarPaths.get(id) ?? (Object.hasOwn(designs, id) ? '/api/profile/avatars/' + id + '?v=2' : undefined);
}

export const avatarId = (id: string) => avatarUrl(id) !== undefined;

const portraits = new Map<string, Promise<Buffer>>();
const legacyImages = new Map<string, Promise<Buffer>>();

export function presetAvatar(id: string) {
  if (!avatarId(id)) return undefined;
  const existing = portraits.get(id);
  if (existing) return existing;
  const image = readFile(join(__dirname, 'assets', 'avatars', id + '.webp')).catch(error => {
    portraits.delete(id);
    throw error;
  });
  portraits.set(id, image);
  return image;
}

export async function displayAvatar(stored: Uint8Array) {
  const image = Buffer.from(stored);
  // Saved presets used to store the generated symbol bytes. Leave every other upload intact.
  const legacy = await Promise.all(Object.keys(designs).map(async id => ({
    id, image: await legacyAvatar(id),
  })));
  const preset = legacy.find(option => option.image.equals(image));
  return preset ? (await presetAvatar(preset.id)) ?? image : image;
}

function legacyAvatar(id: string) {
  const existing = legacyImages.get(id);
  if (existing) return existing;
  const { background, color, path } = designs[id as keyof typeof designs];
  const art = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 200 200">' +
    '<rect width="200" height="200" fill="' + background + '"/>' +
    '<circle cx="100" cy="100" r="82" fill="none" stroke="' + color + '" opacity=".23" stroke-width="2"/>' +
    '<path fill="' + color + '" d="' + path + '"/></svg>',
  );
  const image = sharp(art).webp().toBuffer().catch(error => {
    legacyImages.delete(id);
    throw error;
  });
  legacyImages.set(id, image);
  return image;
}

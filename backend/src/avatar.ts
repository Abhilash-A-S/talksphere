import sharp = require('sharp');

const designs = {
  moon: { label: 'Lavender moon', background: '#3d2860', color: '#d9afff', path: 'M126 37a59 59 0 1 0 27 101 52 52 0 0 1-27-101Z' },
  leaf: { label: 'Mint leaf', background: '#164a42', color: '#92e4bb', path: 'M151 41C89 44 46 78 53 123c22-18 42-28 65-36-29 16-49 37-65 62l9 8 24-30c44 13 75-21 65-86Z' },
  sun: { label: 'Peach sun', background: '#643544', color: '#ffc09d', path: 'M100 32l12 26 27-9-3 29 28 10-21 20 15 25-29 2-2 29-25-15-20 21-11-27-29 3 9-27-26-12 24-16-7-28 28 5 6-28Z' },
  wave: { label: 'Blue wave', background: '#263e67', color: '#a0d9ff', path: 'M39 111c25-1 26-44 65-44 21 0 41 11 52 28-27-11-43-2-43 13 0 17 22 29 47 19-11 14-26 22-49 22-26 0-40-21-54-21-7 0-13 2-18 5Z' },
} as const;

export const avatarId = (id: string) => Object.hasOwn(designs, id);

export const avatarOptions = Object.entries(designs).map(([id, design]) => ({
  id, label: design.label, url: '/api/profile/avatars/' + id,
}));

const images = new Map<string, Promise<Buffer>>();

export function presetAvatar(id: string) {
  if (!avatarId(id)) return undefined;
  const existing = images.get(id);
  if (existing) return existing;
  const { background, color, path } = designs[id as keyof typeof designs];
  const art = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 200 200">' +
    '<rect width="200" height="200" fill="' + background + '"/>' +
    '<circle cx="100" cy="100" r="82" fill="none" stroke="' + color + '" opacity=".23" stroke-width="2"/>' +
    '<path fill="' + color + '" d="' + path + '"/></svg>',
  );
  const image = sharp(art).webp().toBuffer().catch(error => {
    images.delete(id);
    throw error;
  });
  images.set(id, image);
  return image;
}

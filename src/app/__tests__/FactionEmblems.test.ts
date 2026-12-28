import fs from 'node:fs';
import path from 'node:path';
import {
  ASSET_VERSION,
  FACTION_EMBLEM_ASSETS,
  HUMAN_NATIONS,
  versionedAssetUrl,
} from '../AssetManifest';

const MAX_EMBLEM_BYTES = 128 * 1024;
const ASSETS_DIR = path.resolve(__dirname, '..', '..', '..', 'assets');

describe('FACTION_EMBLEM_ASSETS', () => {
  it('covers every human-playable nation with a unique WebP emblem URL', () => {
    const urls = new Set<string>();
    for (const nation of HUMAN_NATIONS) {
      const url = FACTION_EMBLEM_ASSETS[nation];
      expect(url).toBe(`/ui/emblems/${nation}.webp`);
      expect(urls.has(url)).toBe(false);
      urls.add(url);
      expect(versionedAssetUrl(url)).toBe(`${url}?v=${ASSET_VERSION}`);
    }
    expect(urls.size).toBe(HUMAN_NATIONS.length);
  });

  it('references existing valid WebP files within the 128 KB budget', () => {
    for (const nation of HUMAN_NATIONS) {
      const url = FACTION_EMBLEM_ASSETS[nation];
      const diskPath = path.join(ASSETS_DIR, url.slice(1));
      expect(fs.existsSync(diskPath)).toBe(true);

      const stat = fs.statSync(diskPath);
      expect(stat.size).toBeGreaterThan(0);
      expect(stat.size).toBeLessThanOrEqual(MAX_EMBLEM_BYTES);

      const header = Buffer.alloc(12);
      const fd = fs.openSync(diskPath, 'r');
      fs.readSync(fd, header, 0, 12, 0);
      fs.closeSync(fd);
      expect(header.toString('ascii', 0, 4)).toBe('RIFF');
      expect(header.toString('ascii', 8, 12)).toBe('WEBP');
    }
  });
});

import type { TileBounds } from 'wind-gl-core';
import { TileID } from 'wind-gl-core';

export const HALF_WORLD = 20037508.342789244;
export const WORLD_SIZE = HALF_WORLD * 2;
export const MAX_MERCATOR_LATITUDE = 85.05112877980659;

export function mercatorXfromLng(lng: number): number {
  return (180 + lng) / 360;
}

export function mercatorYfromLat(lat: number): number {
  return (180 - (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))) / 360;
}

export function lngFromMercatorX(x: number, wrap = 0): number {
  return x * 360 - 180 + wrap * 360;
}

export function latFromMercatorY(y: number): number {
  const y2 = 180 - y * 360;
  return (360 / Math.PI) * Math.atan(Math.exp((y2 * Math.PI) / 180)) - 90;
}

export function epsg3857ToMercator(mx: number, my: number): { x: number; y: number } {
  return {
    x: (mx + HALF_WORLD) / WORLD_SIZE,
    y: (HALF_WORLD - my) / WORLD_SIZE,
  };
}

export function getTileProjBounds(tileID: TileID) {
  const numTiles = 1 << tileID.z;
  return {
    left: tileID.wrapedX / numTiles,
    top: tileID.wrapedY / numTiles,
    right: (tileID.wrapedX + 1) / numTiles,
    bottom: (tileID.wrapedY + 1) / numTiles,
  };
}

export function getTileBounds(tileID: TileID): TileBounds {
  const { z, x, y, wrap } = tileID;
  const numTiles = 1 << z;
  const leftLng = lngFromMercatorX(x / numTiles, wrap);
  const rightLng = lngFromMercatorX((x + 1) / numTiles, wrap);
  const topLat = latFromMercatorY(y / numTiles);
  const bottomLat = latFromMercatorY((y + 1) / numTiles);

  return [leftLng, bottomLat, rightLng, topLat];
}

export function createTileID(z: number, wrapedX: number, wrapedY: number, wrap: number): TileID {
  const max = Math.pow(2, z);
  const canonicalX = ((wrapedX % max) + max) % max;
  const canonicalY = ((wrapedY % max) + max) % max;
  return new TileID(z, wrap, z, canonicalX, canonicalY, {
    getTileBounds,
    getTileProjBounds,
  });
}

/**
 * Expand neighbor tiles around visible viewport tiles so particle advection
 * near tile boundaries never samples out-of-bounds.
 */
export function expandTiles(tiles: TileID[]): TileID[] {
  const seen = new Set(tiles.map((t) => t.tileKey));
  const extra: TileID[] = [];
  for (const tile of tiles) {
    const max = Math.pow(2, tile.z);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (dx === 0 && dy === 0) continue;
        const nx = tile.wrapedX + dx;
        const ny = tile.wrapedY + dy;
        if (ny < 0 || ny >= max) continue;
        const wrap = Math.floor(nx / max);
        const nt = createTileID(tile.z, nx, ny, wrap);
        if (!seen.has(nt.tileKey)) {
          seen.add(nt.tileKey);
          extra.push(nt);
        }
      }
    }
  }
  return extra;
}

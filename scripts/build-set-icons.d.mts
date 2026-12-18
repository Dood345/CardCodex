/** Types for scripts/build-set-icons.mjs, for the tests that read it (src/data/set-pictures.test.tsx). */
export type SetPictureGame = 'pokemon' | 'pokemon-logos' | 'mtg' | 'ygo';
export interface SetPictureFile {
  file: string;
  url: string;
  kind: 'svg' | 'webp' | 'png';
}
export const SET_PICTURE_DIRS: Record<SetPictureGame, string>;
export const SET_PICTURE_GAMES: SetPictureGame[];
export const ICON_DIR: string;
export const YGO_THUMB: number;
export const LOGO_HEIGHT: number;
export function iconFile(name: string): string;
export function iconNames(): string[];
export function iconProblem(svg: string): string | null;
export function imageKind(bytes: Uint8Array): 'webp' | 'png' | 'jpg' | undefined;
export function setPictureFiles(game: SetPictureGame): SetPictureFile[];
export function syncSetIcons(options?: {
  games?: SetPictureGame[];
  noCache?: boolean;
  log?: (...args: unknown[]) => void;
}): Promise<Record<string, { files: number; made: number; removed: number; bytes: number }>>;
export function checkSetIcons(games?: SetPictureGame[]): string[];

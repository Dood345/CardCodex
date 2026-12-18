/** Types for scripts/build-set-icons.mjs, for the tests that read it (src/data/set-pictures.test.tsx). */
export const ICON_DIR: string;
export function iconFile(name: string): string;
export function iconNames(catalogFile?: string): string[];
export function iconProblem(svg: string): string | null;
export function syncSetIcons(options?: { noCache?: boolean; log?: (...args: unknown[]) => void }): Promise<{ files: number; fetched: number; removed: number; bytes: number }>;
export function checkSetIcons(): string[];

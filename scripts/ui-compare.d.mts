export interface Box { x: number; y: number; width: number; height: number }
export type Side = keyof Box;
export interface Part { name: string; selector?: string; tolerance?: number; ignore?: Side[]; relativeTo?: string }
export interface Screen { name: string; html: string; path: string; designWidth?: number; click?: string; parts: Part[] }
export interface ScreenList { tolerance?: number; screens: Record<string, Screen> }
export interface PartResult { name: string; ok: boolean; reason?: "missing-app" | "missing-design" | "moved"; over?: Side[]; delta?: Box }
export interface CompareOptions { screen?: string; shot?: string; self?: boolean; app: string; path?: string; out?: string; parts?: string; width: number; height: number; tolerance?: number; lang: string }

export function compareParts(parts: Part[], design: Record<string, Box | null>, app: Record<string, Box | null>, tolerance?: number): PartResult[];
export function pickScreens(list: { screens: Record<string, unknown> }, id: string): string[];
export function parseArgs(argv: string[]): CompareOptions;
export function findChrome(env?: Record<string, string | undefined>, platform?: string, exists?: (path: string) => boolean): string;
export function describeResult(result: PartResult): string;

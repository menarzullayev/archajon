export const LAYERS: string[];
export const LAYER_NAMES: Record<string, string>;
export interface Cell { status: 'ok' | 'partial' | 'gap' | 'na'; evidence?: string[]; note?: string; why?: string }
export interface Manifest { docs?: string; layers?: string[]; capabilities: { id: string; name: string; moneyCritical?: boolean; securityCritical?: boolean; cells?: Record<string, Cell> }[] }
export interface Result {
  layers: string[];
  rows: { id: string; name: string; moneyCritical: boolean; cells: Record<string, { status: string; note: string; problems: string[] }> }[];
  invalid: string[]; gaps: string[]; moneyWithoutMutation: string[]; applicable: number; ok: number; percent: number;
}
export function checkEvidence(ev: string, root: string, docs?: string): { ok: boolean; why?: string };
export function evaluate(manifest: Manifest, root: string): Result;
export function render(result: Result): string;

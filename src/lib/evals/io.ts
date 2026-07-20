import type { EvalCase } from './types';
import {
  EvalCaseValidationError,
  validateEvalCaseDraft,
} from './validate';

type UnknownRecord = Record<string, unknown>;

export interface EvalExportV1 {
  version: 1;
  cases: EvalCase[];
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateCases(values: unknown[]): EvalCase[] {
  const cases: EvalCase[] = [];
  const diagnostics: string[] = [];
  const ids = new Set<string>();

  values.forEach((value, index) => {
    const result = validateEvalCaseDraft(value);
    if (!result.ok) {
      diagnostics.push(...result.diagnostics.map(
        (diagnostic) => `case #${index}: ${diagnostic}`,
      ));
      return;
    }

    const { id, createdAt } = result.value;
    if (!id) diagnostics.push(`case #${index}: field id: must be a non-empty string`);
    if (!createdAt) {
      diagnostics.push(
        `case #${index}: field createdAt: must be a non-empty string`,
      );
    }
    const duplicateId = id !== undefined && ids.has(id);
    if (duplicateId) {
      diagnostics.push(`case #${index}: duplicate id "${id}"`);
    }
    if (id) ids.add(id);
    if (id && createdAt && !duplicateId) {
      cases.push({ ...result.value, id, createdAt });
    }
  });

  if (diagnostics.length > 0) throw new EvalCaseValidationError(diagnostics);
  return cases;
}

export function exportCasesJson(cases: EvalCase[]): string {
  const validated = validateCases(cases);
  const payload: EvalExportV1 = { version: 1, cases: validated };
  return JSON.stringify(payload, null, 2);
}

export function importCasesJson(raw: string): EvalCase[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new EvalCaseValidationError([
      `import: not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    ]);
  }

  if (!isRecord(parsed)) {
    throw new EvalCaseValidationError(['import: requires an object']);
  }
  if (parsed.version !== 1) {
    throw new EvalCaseValidationError([
      `import: unsupported export version ${String(parsed.version)}`,
    ]);
  }
  if (!Array.isArray(parsed.cases)) {
    throw new EvalCaseValidationError(['import: cases must be an array']);
  }

  return validateCases(parsed.cases);
}

export function downloadJson(
  cases: EvalCase[],
  filename = 'plan-a-way-evals.json',
): void {
  const content = exportCasesJson(cases);
  let url: string | undefined;
  let anchor: HTMLAnchorElement | undefined;

  try {
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    url = URL.createObjectURL(blob);
    anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
  } finally {
    anchor?.remove();
    if (url) URL.revokeObjectURL(url);
  }
}

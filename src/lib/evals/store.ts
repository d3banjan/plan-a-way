import { idbDelete, idbGetAll, idbPut, idbPutMany } from '../storage/idb';
import type { EvalCase, StoredTrace } from './types';
import {
  EvalCaseValidationError,
  validateEvalCaseDraft,
} from './validate';

function requireCase(input: unknown): EvalCase {
  const result = validateEvalCaseDraft(input);
  if (!result.ok) throw new EvalCaseValidationError(result.diagnostics);

  const { id, createdAt } = result.value;
  const diagnostics: string[] = [];
  if (!id) diagnostics.push('field id: must be a non-empty string');
  if (!createdAt) diagnostics.push('field createdAt: must be a non-empty string');
  if (!id || !createdAt) throw new EvalCaseValidationError(diagnostics);

  return { ...result.value, id, createdAt };
}

export async function saveCase(testCase: EvalCase): Promise<void> {
  const validated = requireCase(testCase);
  await idbPut('cases', { ...validated });
}

export async function saveCases(testCases: EvalCase[]): Promise<void> {
  const validated = testCases.map(requireCase);
  await idbPutMany('cases', validated.map((testCase) => ({ ...testCase })));
}

export async function allCases(): Promise<EvalCase[]> {
  return idbGetAll<EvalCase>('cases');
}

export async function deleteCase(id: string): Promise<void> {
  await idbDelete('cases', id);
}

export async function saveTrace(trace: StoredTrace): Promise<void> {
  await idbPut('traces', { ...trace });
}

export async function allTraces(): Promise<StoredTrace[]> {
  return idbGetAll<StoredTrace>('traces');
}

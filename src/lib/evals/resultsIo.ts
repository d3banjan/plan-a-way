import type { RunResult } from './types';

export interface EvalResultsExportV1 {
  version: 1;
  exportedAt: string;
  results: RunResult[];
}

const DEFAULT_RESULTS_FILENAME = 'plan-a-way-eval-results.json';

export function exportResultsJson(
  results: readonly RunResult[],
  exportedAt: string,
): string {
  if (results.length === 0) throw new Error('No eval results to export');

  const evidence: EvalResultsExportV1 = {
    version: 1,
    exportedAt,
    results: [...results],
  };
  return JSON.stringify(evidence, null, 2);
}

export function downloadResultsJson(
  results: readonly RunResult[],
  exportedAt: string,
  filename = DEFAULT_RESULTS_FILENAME,
): void {
  const contents = exportResultsJson(results, exportedAt);
  const blob = new Blob([contents], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  let anchor: HTMLAnchorElement | undefined;

  try {
    anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
  } finally {
    anchor?.remove();
    URL.revokeObjectURL(url);
  }
}

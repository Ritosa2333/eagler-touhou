import type {Translate} from '../i18n';
import {errorText} from '../services/error-text';
type ReportActions = {download(): void; feedback?: () => void};
type CrashReport = {game?: string; id?: string; createdAt?: string; runtime?: {build?: {version?: string}}; wasmMemoryBytes?: number;
  errors: {source: string; error: {stack?: string; message: string}}[]; logs: {values: unknown[]}[]};
/** Original app3209–3244 error surface, independent of navigation and history. */
export function createStartupErrorModel({translate: t, launched, copyText, toast, now = () => new Date()}: {
  translate: Translate; launched(): boolean; copyText(text: string): Promise<boolean>; toast(message: string, duration: number): void; now?: () => Date;
}) {
  let reportActions: ReportActions | undefined;
  const listeners = new Set<() => void>(); let snapshot: Readonly<{open: boolean; detail: string; reason: string; report?: ReportActions}> = Object.freeze({open: false, detail: '', reason: ''});
  const publish = (open: boolean, detail: string, reason = '') => {snapshot = Object.freeze({open, detail, reason, report: reportActions}); for (const listener of listeners) listener();};
  return {
    subscribe(listener: () => void) {listeners.add(listener); return () => {listeners.delete(listener);};}, getSnapshot: () => snapshot,
    show(error: unknown, context = t('startup.failed'), allowAfterLaunch = false) {
      if (launched() && !allowAfterLaunch) return;
      reportActions = undefined;
      const detail = error instanceof Error ? error.stack || error.message : errorText(error);
      publish(true, `[${now().toLocaleString()}] ${context}\n${detail}`, errorText(error));
    },
    showReport(report: CrashReport, actions: ReportActions) {
      reportActions = actions;
      const errors = report.errors.map(e => `[${e.source}] ${e.error.stack || e.error.message}`).join('\n\n');
      const logs = report.logs.slice(-12).map(l => l.values.map(v => typeof v === 'string' ? v : JSON.stringify(v)).join(' ')).join('\n');
      const identity = [report.game, report.runtime?.build?.version, report.createdAt, report.id,
        report.wasmMemoryBytes == null ? undefined : `WASM ${(report.wasmMemoryBytes / 1048576).toFixed(1)} MiB`].filter(Boolean).join(' | ');
      publish(true, (identity ? identity + '\n\n' : '') + errors + (logs ? '\n\n' + logs : ''), report.errors[0]?.error.message);
    },
    close() {reportActions = undefined; publish(false, '');},
    async copy() {const detail = snapshot.detail; if (detail) toast(t(await copyText(detail) ? 'dialog.errorCopied' : 'dialog.errorCopyFailed'), 3200);},
    dispose() {listeners.clear();},
  };
}
export type StartupErrorModel = ReturnType<typeof createStartupErrorModel>;

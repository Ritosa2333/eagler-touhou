import { Button as UiButton } from '../ui/controls';
import { InputGroup, InputGroupInput } from '../ui/input-group';
import { Progress } from '../ui/progress';
import { TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { closeMainSelectMenus } from './launcher/MainSelect';
import type { DecisionInput, DecisionComparison } from '../models/decisions';
import { animateSurface, type SurfaceAnimation } from '../ui/surface-motion';

const decisionActionClass = 'h-auto min-h-9 whitespace-normal px-3 py-1.5 pointer-coarse:min-h-11 max-[780px]:min-h-11';

/** Main's decision-dialog structure, focus and discard/cancel behavior. No history owner. */
export function ConfirmationDialog({
  open,
  title,
  message,
  confirmText,
  cancelText,
  cancelHref,
  tone = 'normal',
  secondaryText = '',
  variant = '',
  hideCancel = false,
  confirmOnEnter = false,
  input,
  comparison,
  progress,
  onConfirm,
  onCancel,
  onSecondary,
  idPrefix = 'decision',
}: {
  open: boolean;
  title: string;
  message: string;
  confirmText: string;
  cancelText: string;
  cancelHref?: string;
  tone?: 'normal' | 'danger';
  secondaryText?: string;
  variant?: string;
  hideCancel?: boolean;
  confirmOnEnter?: boolean;
  input?: DecisionInput;
  comparison?: DecisionComparison;
  progress?: boolean;
  onConfirm(value?: string): void;
  onCancel(): void;
  onSecondary?(): void;
  idPrefix?: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [inputError, setInputError] = useState('');
  const animation = useRef<SurfaceAnimation | null>(null);
  const finishRef = useRef<(() => void) | null>(null);
  const callbacks = useRef({ onConfirm, onCancel, onSecondary });
  callbacks.current = { onConfirm, onCancel, onSecondary };
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open) return;
    setInputError('');
    closeMainSelectMenus();
    const focusReturn = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let settled = false;
    const closed = () => {
      // Main app.mts8972 settles native close(), not only our button path.
      // A queued close from an effect replay cannot settle a reopened dialog.
      if (dialog.open || settled) return;
      settled = true;
      animation.current?.cancel();
      animation.current = null;
      finishRef.current = null;
      dialog.classList.remove('closing');
      const choice = dialog.returnValue;
      if (choice === 'confirm') callbacks.current.onConfirm(inputRef.current?.value);
      else if (choice === 'secondary') callbacks.current.onSecondary?.();
      else callbacks.current.onCancel();
      if (focusReturn?.isConnected) focusReturn.focus({ preventScroll: true });
    };
    dialog.addEventListener('close', closed);
    dialog.returnValue = 'cancel';
    dialog.setAttribute('data-window-managed', '');
    dialog.showModal();
    animation.current = animateSurface(dialog, 'enter', { kind: 'dialog' });
    (inputRef.current ?? (hideCancel || cancelHref ? confirmRef.current : cancelRef.current))?.focus({ preventScroll: true });
    inputRef.current?.select();
    return () => {
      animation.current?.cancel();
      animation.current = null;
      finishRef.current = null;
      dialog.classList.remove('closing');
      dialog.removeEventListener('close', closed);
      if (dialog.open) dialog.close();
      if (!settled && focusReturn?.isConnected) focusReturn.focus({ preventScroll: true });
    };
  }, [open, hideCancel, cancelHref]);
  function close(choice: 'confirm' | 'cancel' | 'secondary') {
    const dialog = dialogRef.current;
    if (!dialog?.open || finishRef.current) return;
    if (choice === 'confirm' && input) {
      const error = input.validate?.(inputRef.current?.value ?? input.defaultValue);
      setInputError(error ?? '');
      if (error) {
        inputRef.current?.focus({ preventScroll: true });
        return;
      }
    }
    dialog.returnValue = choice;
    const finish = () => {
      if (finishRef.current !== finish) return;
      finishRef.current = null;
      const previous = animation.current;
      animation.current = null;
      dialog.classList.remove('closing');
      if (dialog.open) dialog.close(choice);
      previous?.cancel();
    };
    finishRef.current = finish;
    dialog.classList.add('closing');
    const next = animateSurface(dialog, 'exit', { kind: 'dialog', fromCurrent: true });
    animation.current = next;
    if (next) void next.finished.then(finish, finish);
    else finish();
  }
  return (
    <dialog
      ref={dialogRef}
      className="decision-dialog"
      id={`${idPrefix}Dialog`}
      aria-labelledby={`${idPrefix}Title`}
      aria-describedby={message ? `${idPrefix}Message` : undefined}
      data-tone={tone}
      data-options={String(Number(!hideCancel) + Number(!!secondaryText) + 1)}
      data-variant={variant}
      data-confirm-on-enter={String(confirmOnEnter)}
      data-input={input ? '' : undefined}
      onCancel={(event) => {
        event.preventDefault();
        close('cancel');
      }}
      onKeyDown={(event) => {
        if (
          event.key !== 'Enter' ||
          event.defaultPrevented ||
          event.target instanceof HTMLButtonElement ||
          event.target instanceof Element && !!event.target.closest('a[href]') ||
          (event.nativeEvent as KeyboardEvent).isComposing
        )
          return;
        event.preventDefault();
        if (confirmOnEnter) confirmRef.current?.click();
      }}
    >
      <form
        method="dialog"
        className="decision-window"
        onSubmit={(event) => {
          event.preventDefault();
          const submitter = (event.nativeEvent as SubmitEvent).submitter;
          const value = submitter instanceof HTMLButtonElement ? submitter.value : 'cancel';
          close(value === 'confirm' || value === 'secondary' ? value : 'cancel');
        }}
      >
        <div className="decision-body">
          {!input && (tone === 'danger' || variant === 'browser-warning') && (
            <div className="decision-mark" aria-hidden="true">
              <TriangleAlert />
            </div>
          )}
          <header>
            <strong id={`${idPrefix}Title`}>{title}</strong>
          </header>
          {(message || input) && <p className="decision-message" id={`${idPrefix}Message`}>{message}</p>}
          {progress && <Progress className="decision-progress" value={null} aria-labelledby={`${idPrefix}Title`}/>}
          {comparison && <SaveComparisonCards value={comparison}/>}
          {input && (
            <div className="decision-input">
              <label htmlFor={`${idPrefix}Input`}>{input.label}</label>
              <InputGroup>
                <InputGroupInput
                  ref={inputRef}
                  id={`${idPrefix}Input`}
                  defaultValue={input.defaultValue}
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={inputError ? true : undefined}
                  aria-describedby={inputError || input.description ? `${idPrefix}InputHelp` : undefined}
                  onChange={() => setInputError('')}
                />
              </InputGroup>
              {(input.description || inputError) && (
                <p
                  id={`${idPrefix}InputHelp`}
                  className="decision-input-help"
                  role={inputError ? 'alert' : undefined}
                  data-error={!!inputError}
                >
                  {inputError || input.description}
                </p>
              )}
            </div>
          )}
        </div>
        <footer>
          {!hideCancel && (cancelHref ? <UiButton asChild variant={variant === 'browser-warning' ? 'primary' : undefined} className={`decision-cancel ${decisionActionClass}`}><a href={cancelHref} target="_blank" rel="noopener noreferrer">{cancelText}</a></UiButton> : <UiButton
            type="submit"
            ref={cancelRef}
            className={`decision-cancel ${decisionActionClass}`}
            id={`${idPrefix}Cancel`}
            value="cancel"
          >
            {cancelText}
          </UiButton>)}
          {secondaryText && <UiButton
            variant={variant === 'browser-warning' ? 'primary' : 'action'}
            type="submit"
            className={`decision-secondary ${decisionActionClass}`}
            id={`${idPrefix}Secondary`}
            value="secondary"
          >
            {secondaryText}
          </UiButton>}
          <UiButton
            variant={variant === 'browser-warning' ? 'action' : tone === 'danger' ? 'danger' : 'primary'}
            type="submit"
            ref={confirmRef}
            className={`decision-confirm ${decisionActionClass}${tone === 'danger' ? ' bg-destructive text-destructive-foreground hover:bg-destructive/90' : ''}`}
            id={`${idPrefix}Confirm`}
            value="confirm"
          >
            {confirmText}
          </UiButton>
        </footer>
      </form>
    </dialog>
  );
}

export function SaveComparisonCards({value}: {value: DecisionComparison}) {
  const {preview} = value;
  const task = useRef<AbortController | null>(null);
  const [result, setResult] = useState<DecisionComparison['versions'][number] | 'loading' | 'failed'>();
  useEffect(() => () => task.current?.abort(), []);

  async function requestPreview() {
    if (!preview || task.current) return;
    const controller = new AbortController();
    task.current = controller;
    setResult('loading');
    try {
      const local = await preview.request(controller.signal);
      if (!controller.signal.aborted) setResult(local);
    } catch {
      if (!controller.signal.aborted) setResult('failed');
    } finally {
      task.current = null;
    }
  }

  const [local, cloud] = value.versions;
  const versions = [typeof result === 'object' ? result : local, cloud];
  return <div className="decision-comparison">
    <div className="decision-versions">
      {versions.map(version => <section className="decision-version" data-mark={version.mark?.tone} key={version.title}>
        <header>
          <h3>{version.title}</h3>
          {version.mark && <span className="decision-version-mark">{version.mark.label}</span>}
        </header>
        {version.empty ? <p className="decision-version-empty">{version.empty}</p> : <>
          <p className="decision-version-date"><span>{version.timestamp?.label}</span>{version.timestamp?.value}</p>
          <dl>{version.rows.map(row => <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}</dl>
        </>}
        {preview && version === local && <>
          <UiButton type="button" size="sm" className={decisionActionClass} disabled={result === 'loading'}
            onClick={requestPreview}>{result === 'loading' ? preview.loading : preview.label}</UiButton>
          {result === 'failed' && <p role="status">{preview.failed}</p>}
        </>}
        {!!version.files.length && <details>
          <summary>{value.filesLabel} <span>{version.files.length}</span></summary>
          <ul>{version.files.map(file => <li key={file.name}><span>{file.name}</span><small>{file.size}</small></li>)}</ul>
        </details>}
      </section>)}
    </div>
  </div>;
}

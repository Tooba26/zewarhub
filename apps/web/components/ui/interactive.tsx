'use client';

import { AnimatePresence, m } from 'motion/react';
import { CircleCheck, X } from 'lucide-react';
import {
  createContext,
  use,
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useLocale } from 'next-intl';
import { directionOf } from '@/i18n/routing';
import { cn } from '@/lib/cn';
import { Button } from './button';

export function Tabs({
  label,
  tabs,
}: {
  label: string;
  tabs: { id: string; label: string; content: ReactNode }[];
}) {
  const locale = useLocale();
  const baseId = useId();
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(event: KeyboardEvent) {
    const forward = directionOf(locale) === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const backward = directionOf(locale) === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    let next: number | undefined;
    if (event.key === forward) next = (active + 1) % tabs.length;
    if (event.key === backward) next = (active - 1 + tabs.length) % tabs.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = tabs.length - 1;
    if (next === undefined) return;
    event.preventDefault();
    setActive(next);
    refs.current[next]?.focus();
  }

  return (
    <div>
      <div
        role="tablist"
        aria-label={label}
        onKeyDown={onKeyDown}
        className="border-rule flex gap-1 overflow-x-auto border-b"
      >
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            ref={(element) => {
              refs.current[index] = element;
            }}
            role="tab"
            type="button"
            id={`${baseId}-tab-${tab.id}`}
            aria-selected={index === active}
            aria-controls={`${baseId}-panel-${tab.id}`}
            tabIndex={index === active ? 0 : -1}
            onClick={() => {
              setActive(index);
            }}
            className={cn(
              'control-text -mb-px min-h-11 border-b-2 px-4 py-1.5 whitespace-nowrap',
              index === active
                ? 'border-gold text-ink font-semibold'
                : 'text-muted hover:text-ink border-transparent',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {tabs.map((tab, index) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`${baseId}-panel-${tab.id}`}
          aria-labelledby={`${baseId}-tab-${tab.id}`}
          hidden={index !== active}
          tabIndex={0}
          className="py-4"
        >
          {tab.content}
        </div>
      ))}
    </div>
  );
}

/**
 * Uses the native dialog element, which provides the focus trap, Escape to close, focus return and
 * inert background without extra code.
 */
export function Dialog({
  openLabel,
  title,
  body,
  confirmLabel,
  cancelLabel,
  closeLabel,
  onConfirm,
}: {
  openLabel: string;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  closeLabel: string;
  onConfirm?: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const bodyId = useId();
  const close = () => ref.current?.close();

  return (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          ref.current?.showModal();
        }}
      >
        {openLabel}
      </Button>
      <dialog ref={ref} className="sheet" aria-labelledby={titleId} aria-describedby={bodyId}>
        <div className="flex flex-col gap-3 p-6">
          <div className="flex items-start justify-between gap-4">
            <h3 id={titleId} className="t-heading">
              {title}
            </h3>
            <button
              type="button"
              aria-label={closeLabel}
              onClick={close}
              className="hover:bg-sunken flex size-11 shrink-0 items-center justify-center rounded-[2px]"
            >
              <X aria-hidden className="size-5" />
            </button>
          </div>
          <p id={bodyId} className="text-muted">
            {body}
          </p>
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={close}>
              {cancelLabel}
            </Button>
            <Button
              onClick={() => {
                onConfirm?.();
                close();
              }}
            >
              {confirmLabel}
            </Button>
          </div>
        </div>
      </dialog>
    </>
  );
}

type ToastContextValue = { notify: (message: string) => void };
const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const value = use(ToastContext);
  if (!value) throw new Error('useToast must be used inside ToastProvider');
  return value;
}

const TOAST_MS = 5000;

export function ToastProvider({
  label,
  closeLabel,
  children,
}: {
  label: string;
  closeLabel: string;
  children: ReactNode;
}) {
  const [toasts, setToasts] = useState<{ id: number; message: string }[]>([]);
  const nextId = useRef(0);
  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);
  const value = useMemo<ToastContextValue>(
    () => ({
      notify(message) {
        nextId.current += 1;
        const id = nextId.current;
        setToasts((current) => [...current, { id, message }]);
        setTimeout(() => {
          dismiss(id);
        }, TOAST_MS);
      },
    }),
    [dismiss],
  );

  return (
    <ToastContext value={value}>
      {children}
      {/* The live region stays mounted, because screen readers ignore regions added later. */}
      <div
        role="status"
        aria-label={label}
        className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-center gap-2"
      >
        <AnimatePresence>
          {toasts.map((toast) => (
            <m.div
              key={toast.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 12 }}
              transition={{ duration: 0.25 }}
              className="bg-band text-on-band pointer-events-auto flex items-center gap-3 rounded-[2px] py-2 ps-4 pe-2"
            >
              <CircleCheck aria-hidden className="size-5 shrink-0" />
              <span>{toast.message}</span>
              <button
                type="button"
                aria-label={closeLabel}
                onClick={() => {
                  dismiss(toast.id);
                }}
                className="flex size-9 shrink-0 items-center justify-center"
              >
                <X aria-hidden className="size-4" />
              </button>
            </m.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext>
  );
}

export function ToastButton({ label, message }: { label: string; message: string }) {
  const { notify } = useToast();
  return (
    <Button
      variant="secondary"
      onClick={() => {
        notify(message);
      }}
    >
      {label}
    </Button>
  );
}

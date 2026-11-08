'use client';

import { useSyncExternalStore, type FormHTMLAttributes, type ReactNode, type Ref } from 'react';

const subscribe = () => () => undefined;

/** False during server rendering and before hydration; true once React handles events. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}

/**
 * A form handled by JavaScript. Before the page's script has loaded, a plain form would submit
 * itself as a GET request and put every field, passwords included, into the address bar and
 * server logs. This form uses POST, and its fields stay disabled until the script is ready.
 */
export function ClientForm({
  onSubmit,
  children,
  ref,
  ...rest
}: Omit<FormHTMLAttributes<HTMLFormElement>, 'onSubmit' | 'method' | 'action'> & {
  onSubmit: (event: React.SyntheticEvent<HTMLFormElement>) => Promise<void> | void;
  children: ReactNode;
  ref?: Ref<HTMLFormElement>;
}) {
  const hydrated = useHydrated();
  return (
    <form
      ref={ref}
      method="post"
      {...rest}
      onSubmit={(event) => {
        event.preventDefault();
        void onSubmit(event);
      }}
    >
      <fieldset disabled={!hydrated} className="contents">
        {children}
      </fieldset>
    </form>
  );
}

export const SIDEBAR_COOKIE = 'zewar_sidebar';

/** Read on the server, so the menu renders at its chosen width with no jump on load. */
export function isSidebarCollapsed(value: string | undefined): boolean {
  return value === 'collapsed';
}

import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { AuthShell } from '@/components/auth/auth-shell';
import { parseTheme, THEME_COOKIE } from '@/lib/theme';

/** Seller sign-in and sign-up, kept apart from the customer pages. */
export default async function SellerAuthLayout({ children }: { children: ReactNode }) {
  const jar = await cookies();
  return (
    <AuthShell portal="seller" theme={parseTheme(jar.get(THEME_COOKIE)?.value)}>
      {children}
    </AuthShell>
  );
}

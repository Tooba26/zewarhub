import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { AuthShell } from '@/components/auth/auth-shell';
import { parseTheme, THEME_COOKIE } from '@/lib/theme';

/** Customer sign-in pages, and the shared steps (two-step, email, password reset). */
export default async function AuthLayout({ children }: { children: ReactNode }) {
  const jar = await cookies();
  return (
    <AuthShell portal="customer" theme={parseTheme(jar.get(THEME_COOKIE)?.value)}>
      {children}
    </AuthShell>
  );
}

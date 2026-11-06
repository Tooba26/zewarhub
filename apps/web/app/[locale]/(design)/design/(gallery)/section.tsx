import type { ReactNode } from 'react';

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-rule border-t py-8 first:border-t-0 first:pt-0">
      <h2 className="t-heading mb-5">{title}</h2>
      {children}
    </section>
  );
}

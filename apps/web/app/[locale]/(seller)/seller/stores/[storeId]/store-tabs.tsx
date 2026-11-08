'use client';

import { FileText, Users, type LucideIcon } from 'lucide-react';
import { Link, usePathname } from '@/i18n/navigation';

const ICONS: Record<'team' | 'documents', LucideIcon> = { team: Users, documents: FileText };

export function StoreTabs({
  storeId,
  label,
  tabs,
}: {
  storeId: string;
  label: string;
  tabs: { key: 'team' | 'documents'; label: string }[];
}) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="border-rule border-b">
      <ul className="flex flex-wrap gap-1">
        {tabs.map(({ key, label: text }) => {
          const href = `/seller/stores/${storeId}/${key}`;
          const Icon = ICONS[key];
          const active = pathname === href;
          return (
            <li key={key}>
              <Link
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`hl -mb-px inline-flex min-h-11 items-center gap-2 border-b-2 px-4 ${
                  active ? 'border-gold text-ink font-semibold' : 'text-muted border-transparent'
                }`}
              >
                <Icon aria-hidden className="size-4" />
                {text}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

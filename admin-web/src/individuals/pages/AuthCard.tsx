import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

export const authCardClass = 'mx-auto my-4 max-w-md rounded-3xl border border-indigo-100 bg-white p-5 shadow-lg sm:my-8 sm:p-8';

/** The card shared by the account pages around sign-in. */
export function AuthCard({ icon: Icon, title, description, children }: {
  icon: LucideIcon;
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className={authCardClass}>
      <span className="mb-4 grid size-12 place-items-center rounded-2xl bg-indigo-50 text-indigo-600">
        <Icon className="size-6" aria-hidden />
      </span>
      <h1 className="text-2xl font-extrabold text-indigo-950">{title}</h1>
      {description && <p className="mt-1 text-sm leading-relaxed text-slate-500">{description}</p>}
      {children && <div className="mt-6 space-y-4">{children}</div>}
    </div>
  );
}

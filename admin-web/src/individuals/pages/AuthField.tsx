import { useId, useState, type InputHTMLAttributes } from 'react';
import { Eye, EyeOff, type LucideIcon } from 'lucide-react';

export const authSubmitClass = 'inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-base font-bold text-white shadow-sm transition-colors hover:bg-indigo-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none';

type Props = InputHTMLAttributes<HTMLInputElement> & { label: string; icon: LucideIcon; hint?: string };

/** Labelled input with a leading icon; password fields get a show/hide button. */
export function AuthField({ label, icon: Icon, hint, type = 'text', ...props }: Props) {
  const id = useId();
  const [revealed, setRevealed] = useState(false);
  const password = type === 'password';
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-indigo-950">{label}</label>
      <div className="relative">
        <Icon className="pointer-events-none absolute top-1/2 right-3.5 size-5 -translate-y-1/2 text-slate-400" aria-hidden />
        <input
          {...props}
          id={id}
          type={password && revealed ? 'text' : type}
          aria-describedby={hint ? `${id}-hint` : undefined}
          className={`min-h-12 w-full rounded-xl border border-slate-200 bg-slate-50 pr-11 text-right text-indigo-950 outline-none transition-colors placeholder:text-slate-400 focus:border-indigo-600 focus:bg-white focus:ring-4 focus:ring-indigo-100 disabled:opacity-60 ${password ? 'pl-12' : 'pl-4'}`}
        />
        {password && (
          <button
            type="button"
            onClick={() => setRevealed((value) => !value)}
            aria-label={revealed ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
            aria-pressed={revealed}
            className="absolute top-1/2 left-1 grid size-10 -translate-y-1/2 cursor-pointer place-items-center rounded-lg text-slate-500 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-indigo-600"
          >
            {revealed ? <EyeOff className="size-5" aria-hidden /> : <Eye className="size-5" aria-hidden />}
          </button>
        )}
      </div>
      {hint && <p id={`${id}-hint`} className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

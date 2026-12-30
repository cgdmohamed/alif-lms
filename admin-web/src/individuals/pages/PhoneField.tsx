import { useId } from 'react';
import { Phone } from 'lucide-react';

/** Mobile numbers accepted per country. Keep in step with `PHONE_RULES` on the server. */
export const COUNTRIES = [
  { code: 'SA', name: 'السعودية', dial: '+966', digits: 9, pattern: /^5\d{8}$/, example: '5XXXXXXXX' },
  { code: 'AE', name: 'الإمارات', dial: '+971', digits: 9, pattern: /^5\d{8}$/, example: '5XXXXXXXX' },
  { code: 'KW', name: 'الكويت', dial: '+965', digits: 8, pattern: /^[4569]\d{7}$/, example: '5XXXXXXX' },
  { code: 'QA', name: 'قطر', dial: '+974', digits: 8, pattern: /^[3567]\d{7}$/, example: '3XXXXXXX' },
  { code: 'BH', name: 'البحرين', dial: '+973', digits: 8, pattern: /^[36]\d{7}$/, example: '3XXXXXXX' },
  { code: 'OM', name: 'عُمان', dial: '+968', digits: 8, pattern: /^[79]\d{7}$/, example: '9XXXXXXX' },
  { code: 'JO', name: 'الأردن', dial: '+962', digits: 9, pattern: /^7\d{8}$/, example: '7XXXXXXXX' },
  { code: 'EG', name: 'مصر', dial: '+20', digits: 10, pattern: /^1\d{9}$/, example: '1XXXXXXXXX' },
] as const;

export type PhoneValue = { dial: string; number: string };

/** Latin digits only, without the national leading zero. */
function cleanNumber(value: string): string {
  return value
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/\D/g, '')
    .replace(/^0+/, '');
}

export function parsePhone(value: string | null): PhoneValue {
  const compact = (value ?? '').replace(/[\s-]/g, '');
  const country = COUNTRIES.find((item) => compact.startsWith(item.dial));
  const dial = country?.dial ?? '+966';
  return { dial, number: cleanNumber(country ? compact.slice(dial.length) : compact) };
}

export function isValidPhone({ dial, number }: PhoneValue): boolean {
  return COUNTRIES.some((country) => country.dial === dial && country.pattern.test(number));
}

export function PhoneField({ value, onChange, disabled, required = true }: {
  value: PhoneValue;
  onChange: (value: PhoneValue) => void;
  disabled?: boolean;
  required?: boolean;
}) {
  const id = useId();
  const country = COUNTRIES.find((item) => item.dial === value.dial) ?? COUNTRIES[0];
  const invalid = value.number.length > 0 && !isValidPhone(value);
  const boxClass = 'min-h-12 rounded-xl border border-slate-200 bg-slate-50 text-indigo-950 outline-none focus:border-indigo-600 focus:bg-white focus:ring-4 focus:ring-indigo-100 disabled:opacity-60';
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-indigo-950">رقم الجوال</label>
      <div className="flex gap-2" dir="ltr">
        <select
          aria-label="رمز الدولة"
          value={value.dial}
          disabled={disabled}
          onChange={(event) => onChange({ dial: event.target.value, number: value.number })}
          className={`w-32 shrink-0 cursor-pointer px-2 ${boxClass}`}
        >
          {COUNTRIES.map((item) => (
            <option key={item.code} value={item.dial}>{`${item.dial} ${item.name}`}</option>
          ))}
        </select>
        <div className="relative min-w-0 flex-1">
          <Phone className="pointer-events-none absolute top-1/2 right-3.5 size-5 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            id={id}
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            placeholder={country.example}
            value={value.number}
            disabled={disabled}
            required={required}
            aria-invalid={invalid}
            aria-describedby={`${id}-hint`}
            onChange={(event) => onChange({ dial: value.dial, number: cleanNumber(event.target.value).slice(0, country.digits) })}
            className={`w-full pr-11 pl-4 ${boxClass}`}
          />
        </div>
      </div>
      <p id={`${id}-hint`} className={`mt-1 text-xs ${invalid ? 'text-red-600' : 'text-slate-500'}`}>
        {country.digits} أرقام بدون الصفر، مثل {<bdi dir="ltr">{country.example}</bdi>}
      </p>
    </div>
  );
}

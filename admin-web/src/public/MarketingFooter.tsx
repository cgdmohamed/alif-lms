import type { ReactNode } from 'react';
import alifLogo from '../../../mobile/assets/images/alif-logo.png';
import { getCustomerSession } from '../individuals/api';
import { navigate } from '../individuals/IndividualsApp';
import type { MarketingConfig } from './marketing';

const linkedinIcon = (
  <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden>
    <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.32 1.23v-2.54c0-.21-.17-.38-.38-.38H9.94c-.21 0-.38.17-.38.38v8.87c0 .21.17.38.38.38h2.6c.21 0 .38-.17.38-.38v-4.7c0-.73.59-1.32 1.32-1.32s1.32.59 1.32 1.32v4.7c0 .21.17.38.38.38h2.6c.21 0 .38-.17.38-.38M6.47 9.34a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3m1.3 9.16v-6.98c0-.21-.17-.38-.38-.38H4.55c-.21 0-.38.17-.38.38v6.98c0 .21.17.38.38.38h2.84c.21 0 .38-.17.38-.38" />
  </svg>
);

const xIcon = (
  <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden>
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

const instagramIcon = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="h-4 w-4"
    aria-hidden
  >
    <rect x="2" y="2" width="20" height="20" rx="5" />
    <circle cx="12" cy="12" r="4" />
    <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
  </svg>
);

function SocialIcon({ href, label, icon }: { href: string; label: string; icon: ReactNode }) {
  const className =
    'inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#c7d2fe] text-[#4f46e5] transition-colors';
  if (!href) {
    return (
      <span aria-label={label} className={`${className} opacity-45`}>
        {icon}
      </span>
    );
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      className={`${className} hover:bg-[#4f46e5] hover:text-white`}
    >
      {icon}
    </a>
  );
}

/** Single shared footer for every public page, including `/individuals/*`. */
export function MarketingFooter({ links }: { links?: MarketingConfig['footer'] }) {
  const session = getCustomerSession();
  const social = links ?? { linkedinUrl: '', xUrl: '', instagramUrl: '' };
  return (
    <footer className="border-t border-[#c7d2fe] bg-white">
      <div className="mx-auto w-full max-w-6xl px-4 py-10">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
          <div className="flex flex-col items-center gap-4 md:items-start">
            <div className="flex items-center gap-3">
              <img
                src={alifLogo}
                alt="ألف"
                className="h-12 w-12 rounded-lg object-contain opacity-70 grayscale"
              />
              <div className="text-right">
                <p className="font-bold text-[#312e81]">منصة ألف</p>
                <p className="text-xs text-[#6c757d]">منصة ألف — تعلّم بلا حدود</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <SocialIcon href={social.linkedinUrl} label="LinkedIn" icon={linkedinIcon} />
              <SocialIcon href={social.xUrl} label="X" icon={xIcon} />
              <SocialIcon href={social.instagramUrl} label="Instagram" icon={instagramIcon} />
            </div>
          </div>

          <div className="flex flex-col items-center justify-center gap-2.5 text-sm font-medium text-[#312e81]">
            <button type="button" onClick={() => navigate('/')} className="hover:text-[#4f46e5]">الرئيسية</button>
            <button type="button" onClick={() => navigate('/for-individuals')} className="hover:text-[#4f46e5]">للأفراد</button>
            <button type="button" onClick={() => navigate('/for-schools')} className="hover:text-[#4f46e5]">للمدارس</button>
            <button type="button" onClick={() => navigate('/individuals')} className="hover:text-[#4f46e5]">الدورات</button>
            {session ? (
              <button type="button" onClick={() => navigate('/individuals/orders')} className="hover:text-[#4f46e5]">
                طلباتي
              </button>
            ) : (
              <button type="button" onClick={() => navigate('/individuals/signup')} className="hover:text-[#4f46e5]">
                إنشاء حساب
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 md:justify-end">
            <div className="flex h-16 items-center rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3">
              <img
                src="/brand/business-registration.svg"
                alt="السجل التجاري"
                className="h-10 w-auto object-contain"
              />
            </div>
            <div className="flex h-16 items-center rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3">
              <img
                src="/brand/vat.png"
                alt="الشهادة الضريبية"
                className="h-12 w-auto object-contain"
              />
            </div>
          </div>
        </div>

        <div className="mt-8 border-t border-[#eef2ff] pt-5 text-center text-xs text-[#6c757d]">
          جميع الحقوق محفوظة © 2026
        </div>
      </div>
    </footer>
  );
}

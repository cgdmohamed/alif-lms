import type { ReactNode } from 'react';
import { Mail, MapPin, Phone } from 'lucide-react';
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
      <span aria-label={label} className={`${className} opacity-70`}>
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
  const social = links ?? {
    bio: '',
    contact: { phone: '', email: '', address: '' },
    linkedinUrl: '',
    xUrl: '',
    instagramUrl: '',
  };
  return (
    <footer className="border-t border-[#c7d2fe] bg-white">
      <div className="mx-auto w-full max-w-6xl px-4 py-6 md:py-7">
        <div className="grid grid-cols-1 gap-7 text-center sm:grid-cols-2 sm:text-right lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,1.2fr)_auto]">
          <div className="mx-auto max-w-xs sm:mx-0">
            <div className="flex items-center justify-center gap-3 sm:justify-start">
              <img
                src={alifLogo}
                alt="ألف"
                className="h-12 w-12 object-contain grayscale opacity-75"
              />
              <p className="font-bold text-[#312e81]">منصة ألف</p>
            </div>
            {social.bio ? <p className="mt-2 text-sm leading-6 text-[#64748b]">{social.bio}</p> : null}
          </div>

          <nav aria-label="روابط التذييل" className="flex flex-wrap content-start justify-center gap-x-4 gap-y-2 text-sm font-medium text-[#312e81] sm:justify-start">
            <button type="button" onClick={() => navigate('/')} className="hover:text-[#4f46e5]">الرئيسية</button>
            <button type="button" onClick={() => navigate('/for-individuals')} className="hover:text-[#4f46e5]">للأفراد</button>
            <button type="button" onClick={() => navigate('/for-schools')} className="hover:text-[#4f46e5]">للمدارس</button>
            <button type="button" onClick={() => navigate('/individuals')} className="hover:text-[#4f46e5]">الدورات</button>
            {session ? (
              <button type="button" onClick={() => navigate('/individuals/orders')} className="hover:text-[#4f46e5]">
                طلباتي
              </button>
            ) : null}
          </nav>

          <div className="space-y-2 text-sm text-[#475569]">
            <p className="font-bold text-[#312e81]">تواصل معنا</p>
            {social.contact.phone ? (
              <a
                href={`tel:${social.contact.phone.replace(/[^\d+]/g, '')}`}
                dir="ltr"
                className="flex items-center justify-center gap-2 hover:text-[#4f46e5] sm:justify-start"
              >
                <Phone aria-hidden="true" className="h-4 w-4 shrink-0" />
                <span>{social.contact.phone}</span>
              </a>
            ) : null}
            {social.contact.email ? (
              <a
                href={`mailto:${social.contact.email}`}
                dir="ltr"
                className="flex items-center justify-center gap-2 hover:text-[#4f46e5] sm:justify-start"
              >
                <Mail aria-hidden="true" className="h-4 w-4 shrink-0" />
                <span className="break-all">{social.contact.email}</span>
              </a>
            ) : null}
            {social.contact.address ? (
              <p className="flex items-start justify-center gap-2 sm:justify-start">
                <MapPin aria-hidden="true" className="mt-1 h-4 w-4 shrink-0" />
                <span>{social.contact.address}</span>
              </p>
            ) : null}
          </div>

          <div className="flex items-start justify-center gap-2 sm:justify-start">
            <SocialIcon href={social.linkedinUrl} label="LinkedIn" icon={linkedinIcon} />
            <SocialIcon href={social.xUrl} label="X" icon={xIcon} />
            <SocialIcon href={social.instagramUrl} label="Instagram" icon={instagramIcon} />
          </div>
        </div>

        <div className="mt-5 flex flex-col items-center justify-between gap-4 border-t border-[#eef2ff] pt-5 sm:flex-row">
          <div className="flex items-center gap-4">
            <img
              src="/brand/business-registration.svg"
              alt="شعار المركز السعودي للأعمال"
              className="h-9 w-auto max-w-[170px] object-contain"
            />
            <span aria-hidden="true" className="h-8 w-px bg-[#e2e8f0]" />
            <img
              src="/brand/vat.png"
              alt="شعار ضريبة القيمة المضافة"
              className="h-9 w-auto object-contain"
            />
          </div>
          <p className="text-center text-xs text-[#64748b]">جميع الحقوق محفوظة © 2026</p>
        </div>
      </div>
    </footer>
  );
}

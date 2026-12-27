import { getCustomerSession } from '../individuals/api';
import { navigate } from '../individuals/IndividualsApp';

/** Single shared footer for every public page, including `/individuals/*`. */
export function MarketingFooter() {
  const session = getCustomerSession();
  return (
    <footer className="border-t border-[#c7d2fe] bg-white py-8">
      <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-3 px-4 text-center text-sm text-[#6c757d]">
        <div className="flex flex-wrap items-center justify-center gap-4 font-medium text-[#312e81]">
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
        <p>منصة ألف — تعلّم بلا حدود</p>
        <p>جميع الحقوق محفوظة © 2026</p>
      </div>
    </footer>
  );
}

import { navigate } from '../individuals/IndividualsApp';

export function MarketingFooter() {
  return (
    <footer className="border-t border-[#c7d2fe] bg-white py-8">
      <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-3 px-4 text-center text-sm text-[#6c757d]">
        <div className="flex flex-wrap items-center justify-center gap-4 font-medium text-[#312e81]">
          <button type="button" onClick={() => navigate('/')} className="hover:text-[#4f46e5]">الرئيسية</button>
          <button type="button" onClick={() => navigate('/for-individuals')} className="hover:text-[#4f46e5]">للأفراد</button>
          <button type="button" onClick={() => navigate('/for-schools')} className="hover:text-[#4f46e5]">للمدارس</button>
          <button type="button" onClick={() => { window.location.href = '/admin'; }} className="hover:text-[#4f46e5]">لوحة الإدارة</button>
        </div>
        <p>ألف — تعلّم العربية بأسلوب حديث ومنظّم</p>
        <p>© 2026 ألف. جميع الحقوق محفوظة.</p>
      </div>
    </footer>
  );
}

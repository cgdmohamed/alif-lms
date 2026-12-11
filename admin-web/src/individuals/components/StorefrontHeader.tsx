import { getCustomerSession, navigate } from '../IndividualsApp';

export function StorefrontHeader() {
  const session = getCustomerSession();
  return (
    <header className="sticky top-0 z-40 border-b border-[#c7d2fe] bg-white/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-4">
        <div className="flex items-center gap-3">
          <img src="/alif-logo.png" alt="شعار ألف" className="h-9 w-9 rounded-lg" />
          <span className="text-lg font-bold text-[#312e81]">ألف للأفراد</span>
        </div>
        <nav className="flex items-center gap-4 text-sm font-medium">
          <button
            type="button"
            onClick={() => navigate('/individuals')}
            className="rounded-lg px-3 py-2 text-[#312e81] transition-colors hover:bg-[#eef2ff]"
          >
            الدورات
          </button>
          {session ? (
            <>
              <button
                type="button"
                onClick={() => navigate('/individuals/orders')}
                className="rounded-lg px-3 py-2 text-[#312e81] transition-colors hover:bg-[#eef2ff]"
              >
                طلباتي
              </button>
              <span className="rounded-full bg-[#4f46e5] px-4 py-2 text-sm font-medium text-white">
                {session.customer.name}
              </span>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => navigate('/individuals/login')}
                className="rounded-lg px-3 py-2 text-[#312e81] transition-colors hover:bg-[#eef2ff]"
              >
                دخول
              </button>
              <button
                type="button"
                onClick={() => navigate('/individuals/signup')}
                className="rounded-lg bg-[#4f46e5] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#312e81]"
              >
                حساب جديد
              </button>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

import { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { storeApi, formatHalalas, storefrontMediaUrl, type StorefrontCourse } from '../api';
import { navigate } from '../IndividualsApp';

export function CatalogPage() {
  const [courses, setCourses] = useState<StorefrontCourse[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    storeApi<StorefrontCourse[]>('/storefront/catalog/courses')
      .then((value) => { if (active) { setCourses(value); setError(null); } })
      .catch((err) => { if (active) setError(err); });
    return () => { active = false; };
  }, [retry]);

  return (
    <div>
      <section className="mb-10 rounded-2xl bg-gradient-to-l from-[#4f46e5] to-[#312e81] px-8 py-12 text-white">
        <h1 className="text-3xl font-bold">تعلّم بلا حدود</h1>
        <p className="mt-3 text-lg text-white/85">
          دورات تدريبية عالية الجودة متاحة للجميع — اشترِ مباشرة وتعلّم من تطبيق الموبايل.
        </p>
      </section>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center text-red-700">
          <p>تعذر تحميل الدورات. حاول مرة أخرى.</p>
          <button type="button" onClick={() => { setError(null); setCourses(null); setRetry((value) => value + 1); }} className="mt-3 font-bold underline">
            إعادة المحاولة
          </button>
        </div>
      ) : null}

      {courses === null && !error ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="animate-pulse rounded-xl bg-white p-6 shadow-sm" />
          ))}
        </div>
      ) : null}

      {courses && courses.length === 0 ? (
        <div className="rounded-xl bg-white p-8 text-center text-[#6c757d]">
          لا توجد دورات متاحة للشراء المباشر حالياً. عد قريباً!
          <button type="button" onClick={() => navigate('/contact')} className="mt-3 block w-full font-bold text-[#4f46e5] hover:underline">لديك سؤال؟ تواصل معنا</button>
        </div>
      ) : null}

      {courses && courses.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {courses.map((course) => (
            <button
              key={course.id}
              type="button"
              onClick={() => navigate(`/individuals/courses/${course.id}`)}
              className="group rounded-xl border border-[#c7d2fe] bg-white p-6 text-right shadow-sm transition-all hover:shadow-md"
            >
              {storefrontMediaUrl(course.coverUrl) ? (
                /\.(mp4|webm|mov|ogg|ogv)(\?|$)/i.test(course.coverUrl ?? '') ? (
                  <video src={storefrontMediaUrl(course.coverUrl) ?? undefined} muted playsInline className="mb-4 h-36 w-full rounded-lg object-cover" />
                ) : (
                  <img src={storefrontMediaUrl(course.coverUrl) ?? undefined} alt={course.title} className="mb-4 h-36 w-full rounded-lg object-cover" />
                )
              ) : (
                <div className="mb-4 flex h-36 items-center justify-center rounded-lg bg-[#eef2ff] text-[#4f46e5]"><BookOpen size={40} aria-hidden="true" /></div>
              )}
              <h2 className="text-lg font-bold text-[#1e1b4b] group-hover:text-[#4f46e5]">{course.title}</h2>
              <p className="mt-1 text-sm text-[#6c757d]">{course.lengthLabel} · {course.lessonCount} درساً</p>
              <div className="mt-4 flex items-center justify-between">
                <span className="text-lg font-bold text-[#4f46e5]">
                  {formatHalalas(course.pricing.totalHalalas)}
                </span>
                <span className="text-xs text-[#6c757d]">
                  لمدة {course.pricing.periodMonths} أشهر
                </span>
              </div>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

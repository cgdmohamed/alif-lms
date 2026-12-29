import { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { storeApi, getCustomerSession, formatHalalas, storefrontMediaUrl, type StorefrontCourse } from '../api';
import { navigate } from '../IndividualsApp';
import { PublicLink } from '../../public/PublicLink';

export function CourseDetailPage({ courseId }: { courseId: string }) {
  const [course, setCourse] = useState<StorefrontCourse | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let active = true;
    storeApi<StorefrontCourse>(`/storefront/catalog/courses/${courseId}`)
      .then((value) => { if (active) setCourse(value); })
      .catch((err) => { if (active) setError(err); });
    return () => { active = false; };
  }, [courseId]);

  if (error) {
    return (
      <div className="rounded-xl bg-white p-8 text-center shadow-sm">
        <p className="text-lg text-[#6c757d]">هذه الدورة غير متاحة للشراء المباشر.</p>
        <PublicLink
          href="/individuals"
          className="mt-4 inline-block rounded-lg bg-[#4f46e5] px-6 py-2 text-sm font-medium text-white"
        >
          العودة للدورات
        </PublicLink>
      </div>
    );
  }

  if (!course) {
    return <div className="animate-pulse rounded-xl bg-white p-8 shadow-sm" />;
  }

  const session = getCustomerSession();

  return (
    <div className="space-y-6">
      <PublicLink
        href="/individuals"
        className="inline-block text-sm text-[#6c757d] hover:text-[#4f46e5]"
      >
        ← كل الدورات
      </PublicLink>

      <div className="overflow-hidden rounded-2xl bg-white shadow-sm">
        {storefrontMediaUrl(course.coverUrl) ? (
          /\.(mp4|webm|mov|ogg|ogv)(\?|$)/i.test(course.coverUrl ?? '') ? (
            <video src={storefrontMediaUrl(course.coverUrl) ?? undefined} controls playsInline className="h-52 w-full object-cover" />
          ) : (
            <img src={storefrontMediaUrl(course.coverUrl) ?? undefined} alt={course.title} className="h-52 w-full object-cover" />
          )
        ) : (
          <div className="flex h-52 items-center justify-center bg-[#eef2ff] text-[#4f46e5]"><BookOpen size={56} aria-hidden="true" /></div>
        )}

        <div className="p-8">
          <h1 className="text-2xl font-bold text-[#1e1b4b]">{course.title}</h1>
          <p className="mt-2 text-[#6c757d]">{course.targetAudience}</p>
          {course.description ? <p className="mt-4 leading-relaxed text-[#3730a3]">{course.description}</p> : null}

          <div className="mt-6 flex flex-wrap gap-2">
            {course.categories.map((category) => (
              <span key={category} className="rounded-full bg-[#eef2ff] px-3 py-1 text-xs text-[#312e81]">
                {category}
              </span>
            ))}
          </div>

          <div className="mt-6 grid grid-cols-3 gap-4 rounded-xl bg-[#eef2ff] p-4 text-center">
            <div>
              <div className="text-xl font-bold text-[#312e81]">{course.moduleCount}</div>
              <div className="text-xs text-[#6c757d]">وحدة</div>
            </div>
            <div>
              <div className="text-xl font-bold text-[#312e81]">{course.lessonCount}</div>
              <div className="text-xs text-[#6c757d]">درساً</div>
            </div>
            <div>
              <div className="text-xl font-bold text-[#312e81]">{course.pricing.periodMonths}</div>
              <div className="text-xs text-[#6c757d]">أشهر وصول</div>
            </div>
          </div>

          {course.modules && course.modules.length > 0 ? (
            <div className="mt-6 space-y-2">
              <h3 className="text-sm font-bold text-[#1e1b4b]">محتوى الدورة</h3>
              {course.modules.map((module) => (
                <div key={module.title} className="flex items-center justify-between rounded-lg border border-[#c7d2fe] px-4 py-2">
                  <span className="text-sm text-[#1e1b4b]">{module.title}</span>
                  <span className="text-xs text-[#6c757d]">{module.lessonCount} درساً</span>
                </div>
              ))}
            </div>
          ) : null}

          <div className="mt-8 rounded-xl border border-[#c7d2fe] bg-[#eef2ff] p-6">
            <div className="flex items-baseline justify-between">
              <div>
                <div className="text-sm text-[#6c757d]">السعر شاملاً الضريبة</div>
                <div className="text-2xl font-bold text-[#4f46e5]">
                  {formatHalalas(course.pricing.totalHalalas)}
                </div>
                <div className="text-xs text-[#6c757d]">
                  {formatHalalas(course.pricing.subtotalHalalas)} + ضريبة {formatHalalas(course.pricing.vatAmountHalalas)}
                </div>
              </div>
              <span className="rounded-full bg-[#4f46e5] px-3 py-1 text-xs text-white">الدفع نقداً في المقر</span>
            </div>

            <button
              type="button"
              onClick={() => {
                if (!session) {
                  navigate(`/individuals/login?next=${encodeURIComponent(`/individuals/checkout/${course.id}`)}`);
                  return;
                }
                if (!session.customer.emailVerifiedAt) {
                  navigate('/individuals/verify-email');
                  return;
                }
                navigate(`/individuals/checkout/${course.id}`);
              }}
              className="mt-4 w-full rounded-xl bg-[#4f46e5] py-3 text-center text-lg font-bold text-white transition-colors hover:bg-[#312e81]"
            >
              {session ? 'اشترِ الآن' : 'سجّل الدخول للشراء'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

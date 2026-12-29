import { useEffect, useState } from 'react';
import { ArrowUp } from 'lucide-react';

/** Floating button on the physical left, shown once the visitor has scrolled down. */
export function ScrollToTopButton() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const update = () => setVisible(window.scrollY > 400);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  if (!visible) return null;
  return (
    <button
      type="button"
      aria-label="العودة إلى أعلى الصفحة"
      onClick={() => {
        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
      }}
      className="fixed bottom-4 left-4 z-50 grid size-12 cursor-pointer place-items-center rounded-full bg-[#4f46e5] text-white shadow-lg transition-colors hover:bg-[#312e81] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5]"
    >
      <ArrowUp className="size-5" aria-hidden />
    </button>
  );
}

import { useState, type FormEvent } from 'react';
import { GraduationCap, Pencil, Plus, UserRound } from 'lucide-react';
import {
  Badge, Button, Card, Empty, ErrorBanner, Modal, ModalCancel, errorText,
} from '../../components/ui';
import { PublicLink } from '../../public/PublicLink';
import { storeApi, type Account, type AccountCourse } from '../api';
import { AuthField } from './AuthField';

const MAX_LEARNERS = 10;

const STATUS: Record<AccountCourse['status'], { label: string; tone: 'success' | 'info' | 'neutral'; until: string }> = {
  ACTIVE: { label: 'فعّالة', tone: 'success', until: 'حتى' },
  UPCOMING: { label: 'لم تبدأ', tone: 'info', until: 'حتى' },
  EXPIRED: { label: 'منتهية', tone: 'neutral', until: 'انتهت في' },
};

type Learner = Account['learners'][number];

export function LearnersPanel({ learners, onSaved }: { learners: Learner[]; onSaved: () => Promise<void> }) {
  // null = closed, 'new' = adding, otherwise the learner being edited.
  const [editing, setEditing] = useState<Learner | 'new' | null>(null);

  return (
    <div className="space-y-4">
      {learners.length < MAX_LEARNERS ? (
        <Button onClick={() => setEditing('new')}>
          <Plus aria-hidden />
          إضافة طالب
        </Button>
      ) : null}

      {learners.length === 0 ? <Empty title="لا يوجد طلاب بعد" description="أضف طالباً لشراء الدورات له." /> : null}

      {learners.map((learner) => (
        <Card
          key={learner.id}
          title={learner.name}
          subtitle={learner.grade ? `الصف: ${learner.grade}` : 'لم يُحدد الصف'}
          actions={
            <Button size="sm" variant="outline" onClick={() => setEditing(learner)}>
              <Pencil aria-hidden />
              تعديل
            </Button>
          }
        >
          {learner.courses.length === 0 ? (
            <p className="text-sm text-slate-500">لا توجد دورات لهذا الطالب بعد.</p>
          ) : (
            <ul className="space-y-2">
              {learner.courses.map((course) => (
                <li key={course.courseId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-indigo-50 px-3 py-2 text-sm">
                  {course.slug ? (
                    <PublicLink href={`/individuals/courses/${course.slug}`} className="font-medium text-indigo-700 hover:underline">{course.title}</PublicLink>
                  ) : (
                    <span className="font-medium text-indigo-950">{course.title}</span>
                  )}
                  <span className="flex items-center gap-2">
                    <span className="text-xs text-slate-500">{STATUS[course.status].until} {new Date(course.expiresAt).toLocaleDateString()}</span>
                    <Badge tone={STATUS[course.status].tone}>{STATUS[course.status].label}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ))}

      {editing ? (
        <LearnerDialog learner={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={onSaved} />
      ) : null}
    </div>
  );
}

function LearnerDialog({ learner, onClose, onSaved }: {
  learner: Learner | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState(learner?.name ?? '');
  const [grade, setGrade] = useState(learner?.grade ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const dirty = name !== (learner?.name ?? '') || grade !== (learner?.grade ?? '');
  const valid = name.trim().length >= 2 && grade.trim() !== '';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !valid) return;
    setBusy(true);
    setError(null);
    try {
      await storeApi(learner ? `/storefront/me/learner-profiles/${learner.id}` : '/storefront/me/learner-profiles', {
        method: learner ? 'PATCH' : 'POST',
        body: { name: name.trim(), grade: grade.trim() },
      });
      await onSaved();
      onClose();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={learner ? 'تعديل بيانات الطالب' : 'إضافة طالب'}
      onClose={onClose}
      dirty={dirty}
      busy={busy}
      footer={
        <>
          <ModalCancel disabled={busy} />
          <Button type="submit" form="learner-form" disabled={busy || !valid || !dirty}>{busy ? 'جارٍ الحفظ...' : 'حفظ'}</Button>
        </>
      }
    >
      <form id="learner-form" className="space-y-4" onSubmit={(event) => void submit(event)}>
        <AuthField label="اسم الطالب" icon={UserRound} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} disabled={busy} />
        <AuthField label="الصف الدراسي" icon={GraduationCap} maxLength={50} value={grade} onChange={(e) => setGrade(e.target.value)} disabled={busy} />
        <ErrorBanner error={error} />
      </form>
    </Modal>
  );
}

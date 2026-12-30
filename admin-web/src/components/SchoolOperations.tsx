import { useState, type FormEvent } from 'react';
import { api, apiDownload, apiUpload, formatDate } from '../api/client';
import type {
  Member,
  SchoolDocument,
  SchoolInternalNote,
  SchoolStatus,
} from '../api/types';
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorBanner,
  errorText,
  Field,
  Input,
  Modal,
  NativeSelect,
  SuccessBanner,
  Textarea,
} from './ui';
import { StatusBadge } from './StatusBadge';
import { statusLabel } from '../i18n/status';

type Props = {
  schoolId: string;
  status: SchoolStatus;
  primaryAdminMembershipId?: string | null;
  documents: SchoolDocument[];
  notes: SchoolInternalNote[];
  canManage: boolean;
  canManageNotes: boolean;
  canEdit: boolean;
  onChanged: () => void | Promise<void>;
};

const ACCEPTED_DOCUMENTS =
  '.pdf,.doc,.docx,.txt,.rtf,.odt,.png,.jpg,.jpeg,.gif,.zip';

export function SchoolOperations({
  schoolId,
  status,
  primaryAdminMembershipId,
  documents,
  notes,
  canManage,
  canManageNotes,
  canEdit,
  onChanged,
}: Props) {
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusTarget, setStatusTarget] = useState<SchoolStatus | null>(null);
  const [reason, setReason] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [showReplace, setShowReplace] = useState(false);
  const [candidates, setCandidates] = useState<Member[]>([]);
  const [selectedMembership, setSelectedMembership] = useState('');

  const openLifecycle = (target: SchoolStatus) => {
    setError(null);
    setNotice(null);
    setReason('');
    setStatusTarget(target);
  };

  const saveLifecycle = async (event: FormEvent) => {
    event.preventDefault();
    if (!statusTarget) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/schools/${schoolId}/status`, {
        method: 'PATCH',
        body: { status: statusTarget, reason: reason.trim() },
      });
      setNotice('تم تحديث حالة المدرسة');
      setStatusTarget(null);
      await onChanged();
    } catch (err: unknown) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const uploadDocument = async (event: FormEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.append('file', file);
      const created = await apiUpload<SchoolDocument>(`/schools/${schoolId}/documents`, body);
      setNotice(`تم رفع ${created.fileName}`);
      await onChanged();
    } catch (err: unknown) {
      setError(errorText(err));
    } finally {
      setBusy(false);
      input.value = '';
    }
  };

  const removeDocument = async (documentId: string) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/schools/${schoolId}/documents/${documentId}`, { method: 'DELETE' });
      setNotice('تم حذف المرفق');
      await onChanged();
    } catch (err: unknown) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const addNote = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/schools/${schoolId}/notes`, {
        method: 'POST',
        body: { body: noteBody.trim() },
      });
      setNoteBody('');
      setNotice('تمت إضافة الملاحظة');
      await onChanged();
    } catch (err: unknown) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const openReplace = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const result = await api<Member[]>(`/schools/${schoolId}/admin/candidates`);
      const options = result.filter(
        (member) =>
          member.status === 'ACTIVE' &&
          member.role !== 'STUDENT' &&
          member.id !== primaryAdminMembershipId,
      );
      setCandidates(options);
      setSelectedMembership(options[0]?.id ?? '');
      setShowReplace(true);
    } catch (err: unknown) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const saveReplace = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedMembership) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ sessionsEnded: number }>(
        `/schools/${schoolId}/admin/replace`,
        { method: 'POST', body: { membershipId: selectedMembership } },
      );
      setNotice(
        result.sessionsEnded
          ? `تم تغيير مدير المدرسة. انتهت ${result.sessionsEnded} جلسة للمدير السابق.`
          : 'تم تغيير مدير المدرسة.',
      );
      setShowReplace(false);
      await onChanged();
    } catch (err: unknown) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <ErrorBanner error={error} />
      <SuccessBanner message={notice} />

      <Card
        title="حالة المدرسة وإدارة الفريق"
        subtitle="تغيير الحالة وتعيين مدير المدرسة الأساسي"
        actions={
          canManage ? (
            <div className="row">
              {status === 'ACTIVE' && (
                <>
                  <Button type="button" size="sm" variant="outline" onClick={() => openLifecycle('SUSPENDED')}>
                    إيقاف مؤقت
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => openLifecycle('CLOSED')}>
                    إغلاق
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => void openReplace()} disabled={busy}>
                    تغيير المدير الأساسي
                  </Button>
                </>
              )}
              {status === 'SUSPENDED' && (
                <>
                  <Button type="button" size="sm" onClick={() => openLifecycle('ACTIVE')}>
                    إعادة تفعيل
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => openLifecycle('CLOSED')}>
                    إغلاق
                  </Button>
                </>
              )}
            </div>
          ) : undefined
        }
      >
        <div className="row">
          <Badge tone="info">الحالة الحالية</Badge>
          <StatusBadge status={status} domain="school" />
        </div>
        <p className="muted text-sm">
          {statusLabel(status, 'school')} — التعديلات على بيانات المدرسة وأعضائها متاحة فقط وهي نشطة.
        </p>
      </Card>

      <Card
        title="مستندات المدرسة"
        subtitle="مرفقات خاصة بالمدرسة؛ الروابط تتطلب مصادقة ولا تكشف مسارات التخزين"
        actions={
          canEdit ? (
            <Input
              type="file"
              accept={ACCEPTED_DOCUMENTS}
              aria-label="رفع مستند للمدرسة"
              onChange={(event) => void uploadDocument(event)}
              disabled={busy}
            />
          ) : undefined
        }
      >
        {documents.length === 0 ? (
          <Empty>لا توجد مستندات.</Empty>
        ) : (
          <div className="list">
            {documents.map((document) => (
              <div key={document.id} className="list-item">
                <span className="flex-1">
                  <strong>{document.fileName}</strong>
                  <small className="muted block" dir="ltr">
                    {Math.max(1, Math.ceil(document.sizeBytes / 1024))} KB — {formatDate(document.createdAt)}
                  </small>
                </span>
                {canEdit && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      void apiDownload(
                        `/schools/${schoolId}/documents/${document.id}/file`,
                        document.fileName,
                      )
                    }
                  >
                    تنزيل
                  </Button>
                )}
                {canEdit && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => void removeDocument(document.id)}
                    disabled={busy}
                  >
                    حذف
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {canManageNotes && (
        <Card title="ملاحظات داخلية" subtitle="تُضاف ولا تُعدَّل أو تُحذف؛ لا يراها المعلمون أو الطلاب">
          <form className="form-grid" onSubmit={(event) => void addNote(event)}>
            <Field label="ملاحظة جديدة">
              <Textarea
                required
                minLength={1}
                maxLength={2000}
                value={noteBody}
                onChange={(event) => setNoteBody(event.target.value)}
              />
            </Field>
            <div className="form-actions">
              <Button type="submit" disabled={busy || !noteBody.trim()}>
                إضافة ملاحظة
              </Button>
            </div>
          </form>
          {notes.length === 0 ? (
            <Empty>لا توجد ملاحظات.</Empty>
          ) : (
            <div className="list">
              {notes.map((note) => (
                <div key={note.id} className="list-item">
                  <span className="flex-1">{note.body}</span>
                  <small className="muted">
                    {note.authorName} — {formatDate(note.createdAt)}
                  </small>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {statusTarget && (
        <Modal title="تأكيد تغيير حالة المدرسة" onClose={() => setStatusTarget(null)}>
          <form className="form-grid" onSubmit={(event) => void saveLifecycle(event)}>
            <p className="muted text-sm">
              النقل إلى «{statusLabel(statusTarget, 'school')}» سيمنع التعديلات على المدرسة حتى إعادة تفعيلها.
            </p>
            <Field label="السبب" hint="يُسجَّل في سجل النشاط ويظهر لاحقاً">
              <Textarea
                required
                minLength={3}
                maxLength={500}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setStatusTarget(null)}>
                إلغاء
              </Button>
              <Button type="submit" disabled={busy}>تأكيد</Button>
            </div>
          </form>
        </Modal>
      )}

      {showReplace && (
        <Modal title="تغيير مدير المدرسة الأساسي" onClose={() => setShowReplace(false)}>
          <form className="form-grid" onSubmit={(event) => void saveReplace(event)}>
            <p className="muted text-sm">
              سيُوقف المدير الحالي وتُلغى جلساته، ويصبح الموظف المحدد مديراً أساسياً في معاملة واحدة.
            </p>
            {candidates.length === 0 ? (
              <Empty>لا يوجد موظف نشط متاح لهذا الدور.</Empty>
            ) : (
              <Field label="المدير الجديد">
                <NativeSelect
                  value={selectedMembership}
                  onChange={(event) => setSelectedMembership(event.target.value)}
                >
                  {candidates.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.user.name} — {member.role === 'SCHOOL_ADMIN' ? 'مدير' : 'معلم'}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            )}
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setShowReplace(false)}>
                إلغاء
              </Button>
              <Button type="submit" disabled={busy || !selectedMembership}>تأكيد التغيير</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

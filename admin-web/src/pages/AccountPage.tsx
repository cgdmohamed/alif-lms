import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, formatDate } from '../api/client';
import type { AccountProfile } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { ROLE_LABELS } from '../components/Layout';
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
  PageBack,
  SuccessBanner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui';
import { ErrorState, LoadingState, PageHeader } from '../components/system';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { LOGIN_METHOD_LABELS } from '../i18n/status';

const emptyNameForm = { name: '', currentPassword: '' };
const emptyEmailForm = { email: '', currentPassword: '' };
const emptyPasswordForm = { currentPassword: '', newPassword: '', confirmPassword: '' };

export function AccountPage({ backLabel, onBack }: { backLabel: string; onBack: () => void }) {
  const { refreshMe } = useAuth();
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<'name' | 'email' | 'password' | null>(null);
  const [nameForm, setNameForm] = useState(emptyNameForm);
  const [emailForm, setEmailForm] = useState(emptyEmailForm);
  const [passwordForm, setPasswordForm] = useState(emptyPasswordForm);
  const [pendingRevoke, setPendingRevoke] = useState<{
    id: string;
    label: string;
    others?: boolean;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setProfile(await api<AccountProfile>('/auth/profile'));
    } catch (err) {
      setProfile(null);
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const closeModal = () => {
    setModal(null);
    setError(null);
  };

  const submitName = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api<{ name: string }>('/auth/profile/name', {
        method: 'PATCH',
        body: { name: nameForm.name.trim(), currentPassword: nameForm.currentPassword },
      });
      setNotice(`تم تحديث الاسم إلى ${result.name}.`);
      setNameForm(emptyNameForm);
      setModal(null);
      await refreshMe();
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const submitEmail = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api<{ email: string }>('/auth/profile/email', {
        method: 'PATCH',
        body: { email: emailForm.email.trim(), currentPassword: emailForm.currentPassword },
      });
      setNotice(`تم تحديث البريد الإلكتروني إلى ${result.email} وإنهاء الجلسات الأخرى.`);
      setEmailForm(emptyEmailForm);
      setModal(null);
      await refreshMe();
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const submitPassword = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setError('كلمة المرور الجديدة وتأكيدها غير متطابقين.');
      return;
    }
    setBusy(true);
    try {
      await api('/auth/profile/password', {
        method: 'POST',
        body: {
          currentPassword: passwordForm.currentPassword,
          newPassword: passwordForm.newPassword,
        },
      });
      setNotice('تم تغيير كلمة المرور. انتهت الجلسات الأخرى، وبقيت جلستك الحالية مفتوحة.');
      setPasswordForm(emptyPasswordForm);
      setModal(null);
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    if (!pendingRevoke?.id) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api(`/auth/profile/sessions/revoke`, {
        method: 'POST',
        body: { sessionId: pendingRevoke.id },
      });
      setNotice('تم إنهاء الجلسة.');
      setPendingRevoke(null);
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const revokeOthers = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api<{ revoked: number }>('/auth/profile/sessions/revoke-others', {
        method: 'POST',
      });
      setNotice(result.revoked ? `تم إنهاء ${result.revoked} جلسة أخرى.` : 'لا توجد جلسات أخرى مفتوحة.');
      setPendingRevoke(null);
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const schoolName = (schoolId: string | null) =>
    profile?.user.memberships.find((membership) => membership.schoolId === schoolId)?.school.name ?? '—';

  return (
    <div className="page-stack">
      <PageHeader
        back={<PageBack label={backLabel} onClick={onBack} />}
        title="حسابي"
        description="إدارة حسابك وكلمة مرورك والجلسات النشطة."
      />

      <SuccessBanner message={modal ? null : notice} />
      <ErrorBanner error={modal ? null : error} />

      {loading && !profile ? (
        <LoadingState label="جارٍ تحميل الحساب..." />
      ) : error && !profile ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : !profile ? (
        <Empty>تعذر تحميل الحساب.</Empty>
      ) : (
        <>
          <Card
            title="البيانات الشخصية"
            subtitle="تُستخدم هذه البيانات للتواصل وتسجيل الدخول."
            actions={
              <div className="row">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setError(null);
                    setNameForm({ name: profile.user.name, currentPassword: '' });
                    setModal('name');
                  }}
                >
                  تعديل الاسم
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setError(null);
                    setEmailForm({ email: profile.user.email, currentPassword: '' });
                    setModal('email');
                  }}
                >
                  تعديل البريد الإلكتروني
                </Button>
              </div>
            }
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <span className="text-sm text-muted-foreground">الاسم</span>
                <strong>{profile.user.name}</strong>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-sm text-muted-foreground">البريد الإلكتروني</span>
                <strong dir="ltr">{profile.user.email}</strong>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-sm text-muted-foreground">الدور</span>
                <strong>{ROLE_LABELS[profile.user.globalRole] ?? 'مستخدم'}</strong>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-sm text-muted-foreground">تاريخ إنشاء الحساب</span>
                <strong>{formatDate(profile.user.createdAt)}</strong>
              </div>
              <div className="flex flex-col gap-1 sm:col-span-2">
                <span className="text-sm text-muted-foreground">العضويات النشطة</span>
                <div className="flex flex-wrap gap-2">
                  {profile.user.memberships.length ? (
                    profile.user.memberships.map((membership) => (
                      <Badge key={membership.schoolId} tone="info">
                        {membership.school.name} — {ROLE_LABELS[membership.role] ?? membership.role}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-sm text-muted-foreground">لا توجد عضويات</span>
                  )}
                </div>
              </div>
            </div>
          </Card>

          <Card
            title="كلمة المرور"
            subtitle="كلمة المرور مخصصة لحسابات الموظفين والمديرين؛ الطلاب يدخلون برمز الدخول."
            actions={
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setPasswordForm(emptyPasswordForm);
                  setModal('password');
                }}
              >
                تغيير كلمة المرور
              </Button>
            }
          >
            <p className="text-sm text-muted-foreground">
              عند التغيير تُنهى جميع الجلسات الأخرى، وتبقى جلستك الحالية مفتوحة. استخدم «خروج» في أعلى الصفحة لإنهاء جلستك.
            </p>
          </Card>

          <Card
            title="الجلسات النشطة"
            subtitle={`${profile.sessions.length} جلسة مفتوحة`}
            actions={
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={busy || profile.sessions.length <= 1}
                onClick={() =>
                  setPendingRevoke({ id: '', label: 'جميع الجلسات الأخرى', others: true })
                }
              >
                إنهاء كل الجلسات الأخرى
              </Button>
            }
          >
            {profile.sessions.length === 0 ? (
              <Empty>لا توجد جلسات مفتوحة.</Empty>
            ) : (
              <div className="table-wrap">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>بدء الجلسة</TableHead>
                      <TableHead>تنتهي في</TableHead>
                      <TableHead>الحالة</TableHead>
                      <TableHead>إجراء</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {profile.sessions.map((session) => (
                      <TableRow key={session.id}>
                        <TableCell>{formatDate(session.createdAt)}</TableCell>
                        <TableCell>{formatDate(session.expiresAt)}</TableCell>
                        <TableCell>
                          {session.current ? <Badge tone="success">الجلسة الحالية</Badge> : <Badge tone="neutral">أخرى</Badge>}
                        </TableCell>
                        <TableCell>
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            disabled={busy || session.current}
                            onClick={() =>
                              setPendingRevoke({
                                id: session.id,
                                label: `${formatDate(session.createdAt)} · ${session.current ? 'الجلسة الحالية' : 'جلسة أخرى'}`,
                              })
                            }
                          >
                            {session.current ? 'تُنهى بالخروج' : 'إنهاء'}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Card>

          <Card title="سجل الدخول" subtitle="آخر 20 عملية دخول ناجحة">
            {profile.loginHistory.length === 0 ? (
              <Empty>لا توجد عمليات دخول مسجلة.</Empty>
            ) : (
              <div className="table-wrap">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>الوقت</TableHead>
                      <TableHead>الطريقة</TableHead>
                      <TableHead>المدرسة</TableHead>
                      <TableHead>العنوان</TableHead>
                      <TableHead>الجهاز / المتصفح</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {profile.loginHistory.map((event) => (
                      <TableRow key={event.id}>
                        <TableCell>{formatDate(event.createdAt)}</TableCell>
                        <TableCell>{LOGIN_METHOD_LABELS[event.method]}</TableCell>
                        <TableCell>{schoolName(event.schoolId)}</TableCell>
                        <TableCell dir="ltr">{event.ip ?? '—'}</TableCell>
                        <TableCell className="max-w-64 truncate" title={event.userAgent ?? ''}>
                          {event.userAgent ?? '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Card>

          {modal === 'name' && (
            <Modal title="تعديل الاسم" onClose={closeModal}>
              <ErrorBanner error={error} />
              <form className="form-grid" onSubmit={(event) => void submitName(event)}>
                <Field label="الاسم الجديد">
                  <Input
                    required
                    minLength={2}
                    maxLength={120}
                    value={nameForm.name}
                    onChange={(event) => setNameForm({ ...nameForm, name: event.target.value })}
                  />
                </Field>
                <Field label="كلمة المرور الحالية" hint="مطلوبة لتأكيد تغيير الاسم.">
                  <Input
                    type="password"
                    required
                    value={nameForm.currentPassword}
                    onChange={(event) =>
                      setNameForm({ ...nameForm, currentPassword: event.target.value })
                    }
                  />
                </Field>
                <div className="form-actions">
                  <Button type="button" variant="ghost" disabled={busy} onClick={closeModal}>
                    إلغاء
                  </Button>
                  <Button type="submit" disabled={busy}>
                    حفظ
                  </Button>
                </div>
              </form>
            </Modal>
          )}

          {modal === 'email' && (
            <Modal title="تعديل البريد الإلكتروني" onClose={closeModal}>
              <ErrorBanner error={error} />
              <form className="form-grid" onSubmit={(event) => void submitEmail(event)}>
                <Field label="البريد الإلكتروني الجديد">
                  <Input
                    type="email"
                    dir="ltr"
                    required
                    value={emailForm.email}
                    onChange={(event) => setEmailForm({ ...emailForm, email: event.target.value })}
                  />
                </Field>
                <Field label="كلمة المرور الحالية" hint="لتأكيد تغيير البريد الإلكتروني.">
                  <Input
                    type="password"
                    required
                    value={emailForm.currentPassword}
                    onChange={(event) =>
                      setEmailForm({ ...emailForm, currentPassword: event.target.value })
                    }
                  />
                </Field>
                <div className="form-actions">
                  <Button type="button" variant="ghost" disabled={busy} onClick={closeModal}>
                    إلغاء
                  </Button>
                  <Button type="submit" disabled={busy}>
                    حفظ
                  </Button>
                </div>
              </form>
            </Modal>
          )}

          {modal === 'password' && (
            <Modal title="تغيير كلمة المرور" onClose={closeModal}>
              <ErrorBanner error={error} />
              <form className="form-grid" onSubmit={(event) => void submitPassword(event)}>
                <Field label="كلمة المرور الحالية">
                  <Input
                    type="password"
                    required
                    value={passwordForm.currentPassword}
                    onChange={(event) =>
                      setPasswordForm({ ...passwordForm, currentPassword: event.target.value })
                    }
                  />
                </Field>
                <Field label="كلمة المرور الجديدة" hint="8 أحرف على الأقل.">
                  <Input
                    type="password"
                    required
                    minLength={8}
                    maxLength={72}
                    value={passwordForm.newPassword}
                    onChange={(event) =>
                      setPasswordForm({ ...passwordForm, newPassword: event.target.value })
                    }
                  />
                </Field>
                <Field label="تأكيد كلمة المرور الجديدة">
                  <Input
                    type="password"
                    required
                    minLength={8}
                    maxLength={72}
                    value={passwordForm.confirmPassword}
                    onChange={(event) =>
                      setPasswordForm({ ...passwordForm, confirmPassword: event.target.value })
                    }
                  />
                </Field>
                <div className="form-actions">
                  <Button type="button" variant="ghost" disabled={busy} onClick={closeModal}>
                    إلغاء
                  </Button>
                  <Button type="submit" disabled={busy}>
                    حفظ
                  </Button>
                </div>
              </form>
            </Modal>
          )}
        </>
      )}

      <ConfirmDialog
        open={Boolean(pendingRevoke)}
        onOpenChange={(open) => {
          if (!open) setPendingRevoke(null);
        }}
        title={pendingRevoke?.others ? 'إنهاء الجلسات الأخرى' : 'إنهاء الجلسة'}
        description={
          pendingRevoke?.others
            ? 'سيتم تسجيل الخروج من جميع أجهزتك الأخرى. ستبقى جلستك الحالية مفتوحة.'
            : pendingRevoke
              ? `سيتم إنهاء الجلسة بدءاً من ${pendingRevoke.label}. سيتعين تسجيل الدخول مجدداً على ذلك الجهاز.`
              : undefined
        }
        confirmLabel="إنهاء"
        busy={busy}
        onConfirm={() => void (pendingRevoke?.others ? revokeOthers() : revoke())}
      />
    </div>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { api, formatDate } from '../api/client';
import type { AccessDenialReason, StudentProfile } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { colors, styles } from '../theme';

const ROLE_LABELS: Record<string, string> = {
  PLATFORM_OWNER: 'مدير المنصة',
  PLATFORM_INSTRUCTOR: 'مدرس المنصة',
  SCHOOL_ADMIN: 'أدمن المدرسة',
  SCHOOL_TEACHER: 'معلم',
  STUDENT: 'طالب',
  NONE: 'مستخدم',
};

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'نشط',
  INACTIVE: 'غير نشط',
  PENDING: 'قيد الانتظار',
  EXPIRED: 'منتهي',
  SUBMITTED: 'مُسلَّم',
  GRADED: 'مُقيَّم',
  RETURNED: 'مُعاد',
  SCHEDULED: 'مجدول',
  LIVE: 'مباشر',
  ENDED: 'انتهت',
  CANCELLED: 'ملغية',
  ATTEMPT: 'اختبار',
  SUBMISSION: 'تسليم',
  ATTENDANCE: 'حضور لايف',
  PROGRESS: 'تقدّم',
};

const ACCESS_LABELS: Record<AccessDenialReason, string> = {
  NO_LICENSE: 'لا يوجد ترخيص',
  OVER_CAPACITY: 'المقاعد مكتملة',
  NOT_ASSIGNED: 'غير مُسند',
};

const localStyles = StyleSheet.create({
  codeText: { color: colors.primary, fontWeight: 'bold', fontSize: 18, textAlign: 'right' },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stat: { flexBasis: '30%', minWidth: 96, backgroundColor: colors.primaryLight, borderRadius: 9, padding: 10, gap: 2 },
  statValue: { color: colors.primary, fontWeight: 'bold', fontSize: 18, textAlign: 'right' },
  progressTrack: { height: 8, borderRadius: 999, backgroundColor: colors.border, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 999, backgroundColor: colors.accent },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  inlineBadge: { backgroundColor: colors.primaryLight, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  inlineBadgeText: { color: colors.primary, fontSize: 11 },
  dangerBadge: { backgroundColor: colors.dangerLight, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  dangerBadgeText: { color: colors.danger, fontSize: 11 },
  successBadge: { backgroundColor: colors.successLight, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  successBadgeText: { color: colors.success, fontSize: 11 },
  ltr: { textAlign: 'left', writingDirection: 'ltr' },
});

function status(value: string): string {
  return STATUS_LABELS[value] ?? value;
}

function InfoRow({ label, value, selectable = false, ltr = false }: { label: string; value: string; selectable?: boolean; ltr?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={styles.muted}>{label}</Text>
      <Text style={[styles.text, ltr && localStyles.ltr]} selectable={selectable}>
        {value}
      </Text>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={localStyles.stat}>
      <Text style={localStyles.statValue}>{value}</Text>
      <Text style={styles.tiny}>{label}</Text>
    </View>
  );
}

function Progress({ value }: { value: number }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <View style={localStyles.progressTrack}>
      <View style={[localStyles.progressFill, { width: `${pct}%` }]} />
    </View>
  );
}

function AccessBadge({ access }: { access: StudentProfile['courses'][number]['access'] }) {
  if (access.allowed) {
    return (
      <View style={localStyles.successBadge}>
        <Text style={localStyles.successBadgeText}>متاح</Text>
      </View>
    );
  }
  return (
    <View style={localStyles.dangerBadge}>
      <Text style={localStyles.dangerBadgeText}>
        {access.reason ? ACCESS_LABELS[access.reason] : 'ممنوع'}
      </Text>
    </View>
  );
}

export function ProfileScreen() {
  const { me, session, logout } = useAuth();
  const isStudent = Boolean(
    session?.user.schoolRole === 'STUDENT' ||
      me?.memberships.some((membership) => membership.role === 'STUDENT'),
  );
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [loading, setLoading] = useState(isStudent);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    if (!isStudent) return;
    setLoading(true);
    setError('');
    api<StudentProfile>('/profiles/me')
      .then(setProfile)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'تعذر تحميل الملف'))
      .finally(() => setLoading(false));
  }, [isStudent]);

  useEffect(load, [load]);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <View style={localStyles.rowBetween}>
        <Text style={styles.title}>حسابي</Text>
        {isStudent ? (
          <TouchableOpacity onPress={load} style={[localStyles.inlineBadge, { paddingVertical: 6 }]}>
            <Text style={localStyles.inlineBadgeText}>تحديث</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>{me?.name ?? session?.user.name}</Text>
        <Text style={styles.muted} selectable>
          {me?.email ?? session?.user.email}
        </Text>
        <Text style={styles.text}>
          الدور: {ROLE_LABELS[me?.globalRole ?? ''] ?? me?.globalRole ?? '—'}
        </Text>
      </View>

      {isStudent ? (
        <>
          {error ? (
            <View style={styles.bannerError}>
              <Text style={styles.bannerErrorText}>{error}</Text>
            </View>
          ) : null}

          {loading && !profile ? (
            <Text style={styles.muted}>جارٍ تحميل الملف الشخصي...</Text>
          ) : profile ? (
            <>
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>ملفي 360</Text>
                <Text style={localStyles.codeText} selectable>
                  {profile.identity.studentCode ?? '—'}
                </Text>
                <Text style={styles.tiny}>رمز الدخول — يُستخدم لتسجيل الدخول فقط</Text>
                <View style={styles.divider} />
                <InfoRow label="المدرسة" value={profile.identity.school.name} />
                <InfoRow label="الصف" value={profile.identity.classGroup?.name ?? '—'} />
                <InfoRow label="الحالة" value={status(profile.identity.status)} />
                <InfoRow label="تاريخ الانضمام" value={formatDate(profile.identity.joinedAt)} />
              </View>

              <View style={localStyles.statGrid}>
                <Stat label="دورات مُسندة" value={profile.summary.assignedCourses} />
                <Stat label="متاحة" value={profile.summary.accessibleCourses} />
                <Stat label="متوسط التقدّم" value={`${profile.summary.averageProgress}%`} />
                <Stat label="محاولات" value={profile.summary.quizAttempts} />
                <Stat label="تسليمات" value={profile.summary.submissions} />
                <Stat label="جلسات حضرها" value={profile.summary.attendedSessions} />
              </View>

              <View style={styles.card}>
                <Text style={styles.sectionTitle}>دوراتي وتقدّمي</Text>
                {profile.courses.length === 0 ? (
                  <Text style={styles.muted}>لا توجد دورات مُسندة.</Text>
                ) : (
                  profile.courses.map((course) => (
                    <View key={course.courseId} style={styles.listItem}>
                      <View style={localStyles.rowBetween}>
                        <Text style={styles.text}>{course.title}</Text>
                        <AccessBadge access={course.access} />
                      </View>
                      <Text style={styles.tiny}>
                        {course.license
                          ? `الترخيص: ${status(course.license.status)} · المقاعد ${course.license.used}/${course.license.seats}`
                          : 'لا يوجد ترخيص'}
                      </Text>
                      <Progress value={course.progress?.pct ?? 0} />
                      <Text style={styles.tiny}>
                        التقدّم: {course.progress?.pct ?? 0}% · الاختبارات:{' '}
                        {course.quiz.attempts} محاولة، متوسط {course.quiz.averageScore}
                      </Text>
                    </View>
                  ))
                )}
              </View>

              <View style={styles.card}>
                <Text style={styles.sectionTitle}>تسليماتي</Text>
                {profile.submissions.length === 0 ? (
                  <Text style={styles.muted}>لا توجد تسليمات.</Text>
                ) : (
                  profile.submissions.map((submission) => (
                    <View key={submission.id} style={styles.listItem}>
                      <View style={localStyles.rowBetween}>
                        <Text style={styles.text}>{submission.lessonTitle}</Text>
                        <View style={localStyles.inlineBadge}>
                          <Text style={localStyles.inlineBadgeText}>{status(submission.status)}</Text>
                        </View>
                      </View>
                      <Text style={styles.tiny}>{submission.courseTitle}</Text>
                      <Text style={styles.tiny}>
                        الدرجة: {submission.points ?? '—'}
                        {submission.maxPoints != null ? ` / ${submission.maxPoints}` : ''} ·{' '}
                        {formatDate(submission.submittedAt)}
                      </Text>
                    </View>
                  ))
                )}
              </View>

              <View style={styles.card}>
                <Text style={styles.sectionTitle}>جلسات اللايف</Text>
                {profile.liveSessions.length === 0 ? (
                  <Text style={styles.muted}>لا توجد جلسات مرتبطة بدوراتك.</Text>
                ) : (
                  profile.liveSessions.map((session) => (
                    <View key={session.id} style={styles.listItem}>
                      <View style={localStyles.rowBetween}>
                        <Text style={styles.text}>{session.course.title}</Text>
                        <View
                          style={session.status === 'LIVE' ? localStyles.dangerBadge : localStyles.inlineBadge}
                        >
                          <Text
                            style={
                              session.status === 'LIVE'
                                ? localStyles.dangerBadgeText
                                : localStyles.inlineBadgeText
                            }
                          >
                            {status(session.status)}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.tiny}>{formatDate(session.scheduledAt)}</Text>
                      <Text style={styles.tiny}>
                        الحضور:{' '}
                        {session.attendance
                          ? `${formatDate(session.attendance.joinedAt)}${
                              session.attendance.leftAt
                                ? ` — ${formatDate(session.attendance.leftAt)}`
                                : ''
                            }`
                          : 'لم تحضر'}
                      </Text>
                      {session.hasRecording ? (
                        <Text style={styles.tiny}>التسجيل متاح في الدورة.</Text>
                      ) : null}
                    </View>
                  ))
                )}
              </View>

              <View style={styles.card}>
                <Text style={styles.sectionTitle}>آخر النشاطات</Text>
                {profile.activity.length === 0 ? (
                  <Text style={styles.muted}>لا يوجد نشاط مسجّل.</Text>
                ) : (
                  profile.activity.map((item, index) => (
                    <View key={`${item.type}-${index}`} style={styles.row}>
                      <Text style={styles.muted}>{status(item.type)}</Text>
                      <Text style={styles.text}>{item.label}</Text>
                      <Text style={styles.tiny}>{formatDate(item.at)}</Text>
                    </View>
                  ))
                )}
              </View>
            </>
          ) : null}
        </>
      ) : (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>المدارس</Text>
          {me?.memberships.length ? (
            me.memberships.map((membership) => (
              <View key={membership.schoolId} style={{ marginBottom: 8 }}>
                <Text style={styles.text}>
                  {membership.school.name} — {ROLE_LABELS[membership.role] ?? membership.role}
                </Text>
                <Text style={styles.tiny}>نمط اللايف: {membership.school.liveDeliveryMode}</Text>
              </View>
            ))
          ) : (
            <Text style={styles.muted}>لا توجد عضويات نشطة.</Text>
          )}
        </View>
      )}

      <TouchableOpacity style={styles.button} onPress={() => void logout()}>
        <Text style={styles.buttonText}>تسجيل الخروج</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

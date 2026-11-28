import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { api, formatDate } from '../api/client';
import type { AccessDenialReason, StudentProfile } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import {
  AppButton,
  Badge,
  ConfirmDialog,
  ErrorBanner,
  IconButton,
} from '../components/ui';
import { DetailSkeleton } from '../components/ui/Skeleton';
import { colors, fontSize, minTouch, radius, space, styles as theme } from '../theme';
import { statusInfo } from '../theme/status';

const ROLE_LABELS: Record<string, string> = {
  PLATFORM_OWNER: 'مدير المنصة',
  PLATFORM_OPERATIONS: 'عمليات المنصة',
  PLATFORM_CONTENT_MANAGER: 'مدير محتوى المنصة',
  PLATFORM_FINANCE: 'مالية المنصة',
  PLATFORM_INSTRUCTOR: 'مدرس المنصة',
  SCHOOL_ADMIN: 'أدمن المدرسة',
  SCHOOL_TEACHER: 'معلم',
  STUDENT: 'طالب',
  NONE: 'مستخدم',
};

type ProfileSection = 'overview' | 'courses' | 'submissions' | 'live' | 'activity';

const SECTIONS: Array<{ key: ProfileSection; label: string }> = [
  { key: 'overview', label: 'نظرة عامة' },
  { key: 'courses', label: 'الدورات' },
  { key: 'submissions', label: 'التسليمات' },
  { key: 'live', label: 'اللقاءات' },
  { key: 'activity', label: 'النشاطات' },
];

const localStyles = StyleSheet.create({
  codeText: { color: colors.primary, fontWeight: 'bold', fontSize: 18, textAlign: 'right' },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  stat: {
    flexBasis: '30%',
    minWidth: 96,
    minHeight: minTouch,
    backgroundColor: colors.primaryLight,
    borderRadius: radius.sm,
    padding: space.sm + 2,
    gap: 2,
  },
  statValue: { color: colors.primary, fontWeight: 'bold', fontSize: 18, textAlign: 'right' },
  progressTrack: { height: 8, borderRadius: radius.pill, backgroundColor: colors.border, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.accent },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  sectionTabs: { flexDirection: 'row', gap: space.sm },
  sectionTab: {
    minHeight: minTouch,
    paddingHorizontal: space.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  sectionTabActive: { backgroundColor: colors.primaryLight, borderColor: colors.primary },
  sectionTabText: { color: colors.muted, fontSize: fontSize.tiny, fontWeight: '600' },
  sectionTabTextActive: { color: colors.primary },
  ltr: { textAlign: 'left', writingDirection: 'ltr' },
});

function status(value: string): string {
  return statusInfo(value).label;
}

function InfoRow({ label, value, selectable = false, ltr = false }: { label: string; value: string; selectable?: boolean; ltr?: boolean }) {
  return (
    <View style={theme.row}>
      <Text style={theme.muted}>{label}</Text>
      <Text style={[theme.text, ltr && localStyles.ltr]} selectable={selectable}>
        {value}
      </Text>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={localStyles.stat} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={localStyles.statValue}>{value}</Text>
      <Text style={theme.tiny}>{label}</Text>
    </View>
  );
}

function Progress({ value }: { value: number }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <View
      style={localStyles.progressTrack}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="نسبة التقدّم في الدورة"
      accessibilityValue={{ min: 0, max: 100, now: pct, text: `${pct}%` }}
    >
      <View style={[localStyles.progressFill, { width: `${pct}%` }]} />
    </View>
  );
}

function AccessBadge({ access }: { access: StudentProfile['courses'][number]['access'] }) {
  const statusValue: AccessDenialReason | 'AVAILABLE' | 'BLOCKED' = access.allowed
    ? 'AVAILABLE'
    : access.reason ?? 'BLOCKED';
  return <Badge status={statusValue} icon />;
}

export function ProfileScreen() {
  const { me, session, logout } = useAuth();
  const isStudent = Boolean(
    session?.user.schoolRole === 'STUDENT' ||
      me?.memberships.some((membership) => membership.role === 'STUDENT'),
  );
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [loading, setLoading] = useState(isStudent);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [section, setSection] = useState<ProfileSection>('overview');
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (refresh = false) => {
      if (!isStudent) return;
      if (refresh) setRefreshing(true);
      else setLoading(true);
      try {
        setProfile(await api<StudentProfile>('/profiles/me'));
        setError(null);
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isStudent],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const doLogout = async () => {
    setBusy(true);
    try {
      await logout();
      setConfirmLogout(false);
    } finally {
      setBusy(false);
    }
  };

  const initial = isStudent && loading && !profile;

  return (
    <ScrollView
      style={theme.screen}
      contentContainerStyle={theme.container}
      refreshControl={
        isStudent ? <RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} /> : undefined
      }
      keyboardShouldPersistTaps="handled"
    >
      <View style={localStyles.rowBetween}>
        <View style={{ flex: 1 }}>
          <Text style={theme.sectionTitle}>{me?.name ?? session?.user.name}</Text>
          <Text style={theme.muted} selectable>
            {me?.email ?? session?.user.email}
          </Text>
          <Text style={theme.text}>
            الدور: {ROLE_LABELS[me?.globalRole ?? ''] ?? me?.globalRole ?? '—'}
          </Text>
        </View>
        {isStudent ? (
          <IconButton icon="refresh" label="تحديث الملف الشخصي" onPress={() => void load(true)} busy={refreshing} />
        ) : null}
      </View>

      {isStudent ? (
        <>
          <ErrorBanner error={error} fallback="تعذر تحميل الملف الشخصي" onRetry={() => void load()} />

          {initial ? <DetailSkeleton rows={5} /> : null}

          {profile ? (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={localStyles.sectionTabs}>
                  {SECTIONS.map((item) => (
                    <Pressable
                      key={item.key}
                      accessibilityRole="tab"
                      accessibilityLabel={item.label}
                      accessibilityState={{ selected: section === item.key }}
                      onPress={() => setSection(item.key)}
                      style={[
                        localStyles.sectionTab,
                        section === item.key && localStyles.sectionTabActive,
                      ]}
                    >
                      <Text
                        style={[
                          localStyles.sectionTabText,
                          section === item.key && localStyles.sectionTabTextActive,
                        ]}
                      >
                        {item.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </ScrollView>

              {section === 'overview' ? (
                <>
                  <View style={theme.card}>
                    <Text style={theme.sectionTitle}>ملفي 360</Text>
                    <Text style={localStyles.codeText} selectable>
                      {profile.identity.studentCode ?? '—'}
                    </Text>
                    <Text style={theme.tiny}>رمز الدخول — يُستخدم لتسجيل الدخول فقط</Text>
                    <View style={theme.divider} />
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
                    <Stat label="لقاءات حضرها" value={profile.summary.attendedSessions} />
                  </View>
                </>
              ) : null}

              {section === 'courses' ? (
                <View style={theme.card}>
                  <Text style={theme.sectionTitle}>دوراتي وتقدّمي</Text>
                  {profile.courses.length === 0 ? (
                    <Text style={theme.muted}>لا توجد دورات مُسندة إليك بعد.</Text>
                  ) : (
                    profile.courses.map((course) => (
                      <View key={course.courseId} style={theme.listItem}>
                        <View style={localStyles.rowBetween}>
                          <Text style={theme.text}>{course.title}</Text>
                          <AccessBadge access={course.access} />
                        </View>
                        <Text style={theme.tiny}>
                          {course.license
                            ? `الترخيص: ${status(course.license.status)} · المقاعد ${course.license.used}/${course.license.seats}`
                            : 'لا يوجد ترخيص'}
                        </Text>
                        <Progress value={course.progress?.pct ?? 0} />
                        <Text style={theme.tiny}>
                          التقدّم: {course.progress?.pct ?? 0}% · الاختبارات:{' '}
                          {course.quiz.attempts} محاولة، متوسط {course.quiz.averageScore}
                        </Text>
                      </View>
                    ))
                  )}
                </View>
              ) : null}

              {section === 'submissions' ? (
                <View style={theme.card}>
                  <Text style={theme.sectionTitle}>تسليماتي</Text>
                  {profile.submissions.length === 0 ? (
                    <Text style={theme.muted}>لم تسلّم أي تكليف بعد.</Text>
                  ) : (
                    profile.submissions.map((submission) => (
                      <View key={submission.id} style={theme.listItem}>
                        <View style={localStyles.rowBetween}>
                          <Text style={theme.text}>{submission.lessonTitle}</Text>
                          <Badge status={submission.status} />
                        </View>
                        <Text style={theme.tiny}>{submission.courseTitle}</Text>
                        <Text style={theme.tiny}>
                          الدرجة: {submission.points ?? '—'}
                          {submission.maxPoints != null ? ` / ${submission.maxPoints}` : ''} ·{' '}
                          {formatDate(submission.submittedAt)}
                        </Text>
                      </View>
                    ))
                  )}
                </View>
              ) : null}

              {section === 'live' ? (
                <View style={theme.card}>
                  <Text style={theme.sectionTitle}>اللقاءات</Text>
                  {profile.liveSessions.length === 0 ? (
                    <Text style={theme.muted}>لا توجد لقاءات مرتبطة بدوراتك.</Text>
                  ) : (
                    profile.liveSessions.map((sessionItem) => (
                      <View key={sessionItem.id} style={theme.listItem}>
                        <View style={localStyles.rowBetween}>
                          <Text style={theme.text}>{sessionItem.course.title}</Text>
                          <Badge status={sessionItem.status} icon />
                        </View>
                        <Text style={theme.tiny}>{formatDate(sessionItem.scheduledAt)}</Text>
                        <Text style={theme.tiny}>
                          الحضور:{' '}
                          {sessionItem.attendance
                            ? `${formatDate(sessionItem.attendance.joinedAt)}${
                                sessionItem.attendance.leftAt
                                  ? ` — ${formatDate(sessionItem.attendance.leftAt)}`
                                  : ''
                              }`
                            : 'لم تحضر'}
                        </Text>
                        {sessionItem.hasRecording ? (
                          <Text style={theme.tiny}>التسجيل متاح في الدورة.</Text>
                        ) : null}
                      </View>
                    ))
                  )}
                </View>
              ) : null}

              {section === 'activity' ? (
                <View style={theme.card}>
                  <Text style={theme.sectionTitle}>آخر النشاطات</Text>
                  {profile.activity.length === 0 ? (
                    <Text style={theme.muted}>لا يوجد نشاط مسجّل بعد.</Text>
                  ) : (
                    profile.activity.map((item, index) => (
                      <View key={`${item.type}-${index}`} style={theme.row}>
                        <Text style={theme.muted}>{status(item.type)}</Text>
                        <Text style={theme.text}>{item.label}</Text>
                        <Text style={theme.tiny}>{formatDate(item.at)}</Text>
                      </View>
                    ))
                  )}
                </View>
              ) : null}
            </>
          ) : null}
        </>
      ) : (
        <View style={theme.card}>
          <Text style={theme.sectionTitle}>المدارس</Text>
          {me?.memberships.length ? (
            me.memberships.map((membership) => (
              <View key={membership.schoolId} style={{ marginBottom: space.sm }}>
                <Text style={theme.text}>
                  {membership.school.name} — {ROLE_LABELS[membership.role] ?? membership.role}
                </Text>
                <Text style={theme.tiny}>نمط اللقاءات: {membership.school.liveDeliveryMode}</Text>
              </View>
            ))
          ) : (
            <Text style={theme.muted}>لا توجد عضويات نشطة.</Text>
          )}
        </View>
      )}

      <AppButton
        label="تسجيل الخروج"
        variant="danger"
        icon="close"
        onPress={() => setConfirmLogout(true)}
      />

      <ConfirmDialog
        visible={confirmLogout}
        title="تسجيل الخروج؟"
        message="سيتم إنهاء جلستك على هذا الجهاز وإيقاف إشعارات الدفع المرتبطة بها."
        consequence="يمكنك تسجيل الدخول مجدداً برمز الدخول الخاص بك."
        confirmLabel="تسجيل الخروج"
        busy={busy}
        onConfirm={() => void doLogout()}
        onCancel={() => setConfirmLogout(false)}
      />
    </ScrollView>
  );
}

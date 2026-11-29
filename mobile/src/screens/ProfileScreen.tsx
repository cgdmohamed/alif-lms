import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Text } from '../components/ui/Typography';
import { api, formatDate } from '../api/client';
import type { AccessDenialReason, StudentProfile } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import {
  AppButton,
  Badge,
  ConfirmDialog,
  ErrorBanner,
  IconButton,
  SegmentedControl,
} from '../components/ui';
import { Icon } from '../components/Icon';
import { Sphere } from '../components/art/GeometricShapes';
import { AchievementList } from '../components/ui/Achievements';
import { CompletionHistory } from '../components/ui/CompletionHistory';
import { AnimatedCounter } from '../components/ui/LearningArtwork';
import { ProgressBar, ProgressRing } from '../components/ui/Progress';
import { DetailSkeleton } from '../components/ui/Skeleton';
import {
  colors,
  font,
  fontSize,
  lineHeight,
  minTouch,
  radius,
  space,
  styles as theme,
} from '../theme';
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

const DELIVERY_MODE_LABELS: Record<string, string> = {
  PLATFORM_ONLY: 'مدرسو المنصة فقط',
  SCHOOL_ONLY: 'معلمو المدرسة فقط',
  BOTH: 'مدرسو المنصة ومعلمو المدرسة',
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
  heroCard: {
    position: 'relative',
    overflow: 'hidden',
    borderRadius: radius.hero,
    backgroundColor: colors.deep,
    padding: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  heroArt: {
    position: 'absolute',
    top: -space.lg,
    left: -space.md,
    opacity: 0.55,
  },
  heroIcon: {
    width: 52,
    height: 52,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroCopy: { flex: 1, gap: space.xs },
  heroName: {
    fontFamily: font.bold,
    fontSize: fontSize.card,
    lineHeight: lineHeight.card,
    fontWeight: '700',
    color: '#ffffff',
    textAlign: 'right',
  },
  heroEmail: {
    fontFamily: font.regular,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.neutral,
    textAlign: 'right',
  },
  heroRole: {
    fontFamily: font.medium,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    fontWeight: '500',
    color: colors.lavender,
    textAlign: 'right',
  },
  heroRefresh: { backgroundColor: 'rgba(255,255,255,0.12)', borderColor: 'rgba(255,255,255,0.22)' },
  cardTitle: {
    fontFamily: font.bold,
    fontSize: fontSize.card,
    lineHeight: lineHeight.card,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  codeWrap: {
    alignSelf: 'flex-start',
    backgroundColor: colors.selected,
    borderRadius: radius.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  codeText: {
    fontFamily: font.bold,
    fontSize: fontSize.bodyLarge,
    lineHeight: lineHeight.bodyLarge,
    fontWeight: '700',
    color: colors.primary,
    textAlign: 'left',
    writingDirection: 'ltr',
  },
  infoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  infoValue: {
    fontFamily: font.regular,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.text,
    textAlign: 'right',
  },
  ltr: { textAlign: 'left', writingDirection: 'ltr' },
  learningOverview: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md, backgroundColor: colors.deep, padding: space.lg, borderRadius: radius.hero },
  insightGrid: { gap: space.md },
  insightGridWide: { flexDirection: 'row', alignItems: 'flex-start' },
  historyColumn: { flex: 2, minWidth: 0 },
  achievementColumn: { flex: 1, minWidth: 0, gap: space.md },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  stat: {
    flexBasis: '45%',
    flexGrow: 1,
    minWidth: 96,
    minHeight: minTouch,
    backgroundColor: colors.soft,
    borderRadius: radius.md,
    padding: space.md,
    gap: space.xs,

  },
  statPrimary: { flexBasis: '100%', backgroundColor: colors.selected },
  statValue: {
    fontFamily: font.bold,
    fontSize: fontSize.bodyLarge,
    lineHeight: lineHeight.bodyLarge,
    fontWeight: '700',
    color: colors.primary,
    textAlign: 'right',
  },
  timelineRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingVertical: space.md, borderBottomWidth: 1, borderColor: colors.neutral },
  timelineDot: { width: 10, height: 10, marginTop: 8, borderRadius: radius.pill, backgroundColor: colors.primary },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  sectionTabs: { minWidth: 560 },
  logout: { width: '100%' },
});

function status(value: string): string {
  return statusInfo(value).label;
}

function InfoRow({ label, value, selectable = false, ltr = false }: { label: string; value: string; selectable?: boolean; ltr?: boolean }) {
  return (
    <View style={localStyles.infoRow}>
      <Text style={theme.muted}>{label}</Text>
      <Text style={[localStyles.infoValue, ltr && localStyles.ltr]} selectable={selectable}>
        {value}
      </Text>
    </View>
  );
}

function Stat({ label, value, primary = false }: { label: string; value: string | number; primary?: boolean }) {
  return (
    <View style={[localStyles.stat, primary && localStyles.statPrimary]} accessible accessibilityLabel={`${label}: ${value}`}>
      {typeof value === 'number' ? <AnimatedCounter value={value} style={localStyles.statValue} /> : <Text style={localStyles.statValue}>{value}</Text>}
      <Text style={theme.tiny}>{label}</Text>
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
  const { width, fontScale } = useWindowDimensions();
  const wide = width >= 700 && fontScale <= 1.35;
  const isStudent = (me?.schoolRole ?? session?.user.schoolRole) === 'STUDENT';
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
      <View style={localStyles.heroCard}>
        <View
          style={localStyles.heroArt}
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
        >
          <Sphere size={96} opacity={0.85} />
        </View>
        <View style={localStyles.heroIcon}>
          <Icon name="profile" size={26} color="#ffffff" />
        </View>
        <View style={localStyles.heroCopy}>
          <Text style={localStyles.heroName}>{me?.name ?? session?.user.name}</Text>
          <Text style={localStyles.heroEmail} selectable>
            {me?.email ?? session?.user.email}
          </Text>
          <Text style={localStyles.heroRole}>
            {isStudent ? 'طالب' : ROLE_LABELS[session?.user.schoolRole ?? me?.globalRole ?? ''] ?? 'عضو المدرسة'}
          </Text>
        </View>
        {isStudent ? (
          <IconButton
            icon="refresh"
            label="تحديث الملف الشخصي"
            onPress={() => void load(true)}
            busy={refreshing}
            light
            style={localStyles.heroRefresh}
          />
        ) : null}
      </View>

      {isStudent ? (
        <>
          <ErrorBanner error={error} fallback="تعذر تحميل الملف الشخصي" onRetry={() => void load()} />

          {initial ? <DetailSkeleton rows={5} /> : null}

          {profile ? (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <SegmentedControl
                  accessibilityLabel="أقسام الملف الشخصي"
                  value={section}
                  onChange={setSection}
                  options={SECTIONS.map((item) => ({ value: item.key, label: item.label }))}
                  style={localStyles.sectionTabs}
                />
              </ScrollView>

              {section === 'overview' ? (
                <>
                  <View style={localStyles.learningOverview}>
                    <View style={{ flex: 1, minWidth: 120, gap: space.sm }}>
                      <Text style={localStyles.heroName}>رحلتك التعليمية</Text>
                      <Text style={localStyles.heroEmail}>{profile.summary.assignedCourses} دورات مسندة · {profile.summary.accessibleCourses} متاحة</Text>
                      {!profile.courses.some(c => c.progress !== null) ? <Text style={localStyles.heroEmail}>لا توجد بيانات تقدّم بعد</Text> : null}
                    </View>
                    {profile.courses.some(c => c.progress !== null) ? <ProgressRing value={profile.summary.averageProgress} dark label="متوسط التقدّم" /> : null}
                  </View>
                  <View style={theme.card}>
                    <Text style={localStyles.cardTitle}>بياناتي الدراسية</Text>
                    <View style={localStyles.codeWrap}>
                      <Text style={localStyles.codeText} selectable>
                        {profile.identity.studentCode ?? '—'}
                      </Text>
                    </View>
                    <Text style={theme.tiny}>رمز الدخول — يُستخدم لتسجيل الدخول فقط</Text>
                    <View style={theme.divider} />
                    <InfoRow label="المدرسة" value={profile.identity.school.name} />
                    <InfoRow label="الصف" value={profile.identity.classGroup?.name ?? '—'} />
                    <InfoRow label="الحالة" value={status(profile.identity.status)} />
                    <InfoRow label="تاريخ الانضمام" value={formatDate(profile.identity.joinedAt)} />
                  </View>

                  <View style={[localStyles.insightGrid, wide && localStyles.insightGridWide]}>
                    <View style={wide && localStyles.historyColumn}>
                      {profile.completionHistory ? <CompletionHistory days={profile.completionHistory} asOf={profile.completionHistoryAsOf} /> : null}
                    </View>
                    <View style={localStyles.achievementColumn}>
                      {profile.achievements ? <AchievementList achievements={profile.achievements} /> : null}
                      <View style={localStyles.statGrid}>
                        <Stat label="بنود تقييم مسجّلة" value={profile.summary.quizAttempts} />
                        <Stat label="تسليمات" value={profile.summary.submissions} />
                        <Stat label="الحضور ضمن آخر ٢٠ لقاءً" value={profile.summary.attendedSessions} primary />
                      </View>
                    </View>
                  </View>
                </>
              ) : null}

              {section === 'courses' ? (
                <View style={theme.card}>
                  <Text style={localStyles.cardTitle}>دوراتي وتقدّمي</Text>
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
                        {course.progress ? <ProgressBar value={course.progress.pct} /> : null}
                        <Text style={theme.tiny}>
                          التقدّم: {course.progress ? `${course.progress.pct}%` : 'غير متاح'}
                          {course.quiz.attempts > 0 ? ` · ${course.quiz.attempts} بنود تقييم مسجّلة` : ''}
                        </Text>
                      </View>
                    ))
                  )}
                </View>
              ) : null}

              {section === 'submissions' ? (
                <View style={theme.card}>
                  <Text style={localStyles.cardTitle}>تسليماتي</Text>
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
                  <Text style={localStyles.cardTitle}>اللقاءات</Text>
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
                  <Text style={localStyles.cardTitle}>آخر النشاطات</Text>
                  {profile.activity.length === 0 ? (
                    <Text style={theme.muted}>لا يوجد نشاط مسجّل بعد.</Text>
                  ) : (
                    profile.activity.map((item, index) => (
                      <View key={`${item.type}-${index}`} style={localStyles.timelineRow}>
                        <View style={localStyles.timelineDot} />
                        <View style={{ flex: 1, gap: space.xs }}>
                          <Text style={theme.text}>{item.label}</Text>
                          <Text style={theme.tiny}>{status(item.type)} · {formatDate(item.at)}</Text>
                        </View>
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
          <Text style={localStyles.cardTitle}>المدارس</Text>
          {me?.memberships.length ? (
            me.memberships.map((membership) => (
              <View key={membership.schoolId} style={{ marginBottom: space.sm }}>
                <Text style={theme.text}>
                  {membership.school.name} — {ROLE_LABELS[membership.role] ?? membership.role}
                </Text>
                <Text style={theme.tiny}>جهة تقديم اللقاءات: {DELIVERY_MODE_LABELS[membership.school.liveDeliveryMode] ?? 'غير محددة'}</Text>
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
        style={localStyles.logout}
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

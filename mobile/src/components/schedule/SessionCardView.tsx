import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { LiveSession } from '../../api/types';
import { space, styles as themeStyles } from '../../theme';
import { Text } from '../ui/Typography';
import { ScheduleCard, sessionToEntry } from './ScheduleList';

/**
 * The live tab's session row. It is a thin presentation wrapper around the
 * schedule card so both screens share one layout and one status badge.
 */
export function SessionCardView({
  session,
  actions,
  footer,
  onPress,
}: {
  session: LiveSession;
  actions?: ReactNode;
  footer?: ReactNode;
  onPress?: () => void;
}) {
  const entry = sessionToEntry(session, onPress, actions);
  return <ScheduleCard entry={{ ...entry, footer }} />;
}

/** Extra session metadata used by the live tab; the timetable omits it. */
export function SessionCardFooter({ session }: { session: LiveSession }) {
  const lines = [
    session.school?.name ? `المدرسة: ${session.school.name}` : null,
    session.instructor?.specializations.length
      ? `تخصص المدرس: ${session.instructor.specializations.join('، ')}`
      : null,
    `المصدر: ${session.deliverySource === 'PLATFORM' ? 'مدرسو المنصة' : 'معلمو المدرسة'}${
      session.deliveryException ? ' · استثناء' : ''
    }`,
  ].filter((line): line is string => Boolean(line));

  return (
    <View style={localStyles.footer}>
      {lines.map((line) => (
        <Text key={line} style={themeStyles.tiny}>{line}</Text>
      ))}
    </View>
  );
}

const localStyles = StyleSheet.create({
  footer: { gap: space.xs },
});

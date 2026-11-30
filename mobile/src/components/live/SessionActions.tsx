import type { GestureResponderEvent } from 'react-native';
import { StyleSheet, View } from 'react-native';
import type { LiveSession } from '../../api/types';
import { canJoinSession } from '../schedule/sessionModel';
import { AppButton } from '../ui';
import { Text } from '../ui/Typography';
import { statusInfo } from '../../theme/status';
import { colors, font, fontSize, lineHeight, space } from '../../theme';

/** Join/manage controls shared by the schedule timetable and the live tab. */
export function SessionActions({
  session,
  now,
  canManage,
  onJoin,
  onChangeStatus,
}: {
  session: LiveSession;
  now: number;
  canManage: boolean;
  onJoin: (session: LiveSession) => void;
  onChangeStatus: (session: LiveSession, action: 'start' | 'end') => void;
}) {
  const pressed = (event: GestureResponderEvent, run: () => void) => {
    event.stopPropagation();
    run();
  };

  if (session.status === 'ENDED' || session.status === 'CANCELLED') return null;

  const joinable = canJoinSession(session, now);
  // A muted note replaces the old disabled "قريباً" button.
  const note = joinable ? null : session.status === 'SCHEDULED'
    ? `الانضمام عند بدء اللقاء (${statusInfo(session.status).label})`
    : null;

  return (
    <View style={localStyles.actions}>
      {canManage && session.status === 'SCHEDULED' ? (
        <AppButton
          label="بدء اللقاء"
          icon="play"
          hint="يبدأ اللقاء ويسمح للطلاب بالانضمام"
          onPress={(event) => pressed(event, () => onChangeStatus(session, 'start'))}
          style={localStyles.button}
          textStyle={localStyles.buttonText}
        />
      ) : null}
      {canManage && session.status === 'LIVE' ? (
        <AppButton
          label="إنهاء اللقاء"
          variant="secondary"
          icon="close"
          hint="ينهي اللقاء الحالي"
          onPress={(event) => pressed(event, () => onChangeStatus(session, 'end'))}
          style={localStyles.button}
          textStyle={localStyles.buttonText}
        />
      ) : null}
      {joinable ? (
        <AppButton
          label="انضمام"
          variant={canManage ? 'secondary' : 'primary'}
          icon="live"
          onPress={(event) => pressed(event, () => onJoin(session))}
          style={localStyles.button}
          textStyle={localStyles.buttonText}
        />
      ) : null}
      {note ? <Text style={localStyles.note}>{note}</Text> : null}
    </View>
  );
}

const localStyles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  button: { flexGrow: 1, flexBasis: 120, paddingHorizontal: space.sm },
  buttonText: {
    fontFamily: font.medium,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    fontWeight: '500',
  },
  note: {
    flexShrink: 1,
    fontFamily: font.regular,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'right',
  },
});

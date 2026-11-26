import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { colors } from '../theme';
import type { IconName } from './icons';

type IoniconsName = ComponentProps<typeof Ionicons>['name'];

/** Mapping from semantic names to the single vector set (Ionicons via Expo). */
const VECTOR_ICONS: Record<IconName, IoniconsName> = {
  course: 'book-outline',
  quiz: 'help-circle-outline',
  assignment: 'clipboard-outline',
  schedule: 'calendar-outline',
  live: 'videocam-outline',
  notifications: 'notifications-outline',
  profile: 'person-outline',
  back: 'arrow-forward',
  forward: 'arrow-back-outline',
  attach: 'attach-outline',
  document: 'document-text-outline',
  play: 'play-circle-outline',
  video: 'videocam-outline',
  close: 'close-outline',
  trash: 'trash-outline',
  check: 'checkmark-circle-outline',
  refresh: 'refresh-outline',
  settings: 'settings-outline',
  warning: 'warning-outline',
  info: 'information-circle-outline',
  error: 'alert-circle-outline',
  chevronDown: 'chevron-down-outline',
  chevronUp: 'chevron-up-outline',
  brand: 'school-outline',
  clock: 'time-outline',
  empty: 'file-tray-outline',
  send: 'send-outline',
  trophy: 'trophy-outline',
  list: 'list-outline',
  offline: 'cloud-offline-outline',
  circle: 'ellipse-outline',
  mic: 'mic-outline',
  micOff: 'mic-off-outline',
  cameraOff: 'videocam-off-outline',
  hand: 'hand-left-outline',
  question: 'help-circle-outline',
  fullscreen: 'expand-outline',
  minimize: 'contract-outline',
  leave: 'exit-outline',
  users: 'people-outline',
  signal: 'cellular-outline',
};

export function Icon({
  name,
  size = 20,
  color = colors.primary,
  accessibilityLabel,
}: {
  name: IconName;
  size?: number;
  color?: string;
  accessibilityLabel?: string;
}) {
  return (
    <Ionicons
      name={VECTOR_ICONS[name]}
      size={size}
      color={color}
      accessible={Boolean(accessibilityLabel)}
      accessibilityLabel={accessibilityLabel}
      importantForAccessibility={accessibilityLabel ? 'yes' : 'no'}
    />
  );
}

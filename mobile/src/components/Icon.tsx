import {
  ArrowLeft,
  ArrowDownUp,
  ChartNoAxesColumnIncreasing,
  Grid3x3,
  ListChecks,
  LocateFixed,
  MessageSquare,
  MoveHorizontal,
  RectangleEllipsis,
  ToggleLeft,
  ArrowRight,
  Bell,
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Circle,
  CircleCheck,
  CircleExclamationPoint,
  CirclePlay,
  CircleQuestionMark,
  ClipboardList,
  Clock3,
  CloudOff,
  FileText,
  GraduationCap,
  Hand,
  Inbox,
  Info,
  List,
  LogOut,
  Maximize,
  Mic,
  MicOff,
  Minimize,
  Paperclip,
  RefreshCw,
  Send,
  Settings,
  Signal,
  Trash,
  TriangleExclamationPoint,
  Trophy,
  UserRound,
  Users,
  Video,
  VideoOff,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import { colors } from '../theme';
import type { IconName } from './icons';

/**
 * One semantic icon vocabulary for the mobile app. Screens never reference raw
 * icon-pack names, so the vector set can be swapped in one place.
 *
 * Lucide outline icons use rounded caps/joins and a consistent 1.8 stroke.
 */
const VECTOR_ICONS: Record<IconName, LucideIcon> = {
  course: BookOpen,
  quiz: CircleQuestionMark,
  assignment: ClipboardList,
  schedule: CalendarDays,
  live: Video,
  notifications: Bell,
  profile: UserRound,
  // Arabic RTL: "back" points right, "forward" points left.
  back: ArrowRight,
  forward: ArrowLeft,
  attach: Paperclip,
  document: FileText,
  play: CirclePlay,
  video: Video,
  close: X,
  trash: Trash,
  check: CircleCheck,
  refresh: RefreshCw,
  settings: Settings,
  warning: TriangleExclamationPoint,
  info: Info,
  error: CircleExclamationPoint,
  chevronDown: ChevronDown,
  chevronUp: ChevronUp,
  brand: GraduationCap,
  clock: Clock3,
  empty: Inbox,
  send: Send,
  trophy: Trophy,
  list: List,
  offline: CloudOff,
  circle: Circle,
  mic: Mic,
  micOff: MicOff,
  cameraOff: VideoOff,
  hand: Hand,
  question: CircleQuestionMark,
  fullscreen: Maximize,
  minimize: Minimize,
  leave: LogOut,
  users: Users,
  signal: Signal,
  crossword: Grid3x3,
  wordSearch: LocateFixed,
  multipleChoice: ListChecks,
  trueFalse: ToggleLeft,
  matching: MoveHorizontal,
  ordering: ArrowDownUp,
  fillBlanks: RectangleEllipsis,
  poll: ChartNoAxesColumnIncreasing,
  openAnswer: MessageSquare,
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
  const Vector = VECTOR_ICONS[name];
  return (
    <Vector
      size={size}
      color={color}
      strokeWidth={1.8}
      {...(accessibilityLabel ? { accessible: true, accessibilityLabel } : { accessible: false, 'aria-hidden': true })}
    />
  );
}

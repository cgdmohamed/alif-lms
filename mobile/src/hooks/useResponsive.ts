import { useWindowDimensions, type ViewStyle } from 'react-native';
import { space } from '../theme';

export function getBreakpoint(width: number) {
  if (width >= 840) return 'expanded';
  if (width >= 600) return 'medium';
  return 'compact';
}

export function useResponsive() {
  const { width, height, fontScale } = useWindowDimensions();
  const breakpoint = getBreakpoint(width);
  const compact = breakpoint === 'compact';
  const expanded = breakpoint === 'expanded';
  return {
    width,
    height,
    fontScale,
    compact,
    // Keep room for scaled Arabic copy before switching to side-by-side panes.
    split: expanded && fontScale <= 1.3,
    grid: !compact && fontScale <= (expanded ? 1.3 : 1.15),
    content: compact ? undefined : { paddingHorizontal: expanded ? space.xxl : space.xl },
  };
}

export function centeredContent(maxWidth: number): ViewStyle {
  return { width: '100%', maxWidth, alignSelf: 'center' };
}

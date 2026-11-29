import { useId } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import {
  Circle,
  Defs,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
  Svg,
} from 'react-native-svg';
import { colors } from '../../theme';

/**
 * Approved abstract geometric vocabulary. These are decorative only: never
 * place them over data tables, charts, navigation, live video or long reading.
 */
type ShapeProps = {
  size?: number;
  opacity?: number;
  style?: StyleProp<ViewStyle>;
};

const baseStyle = StyleSheet.create({
  shape: { alignSelf: 'center' },
});

function useGradientId(prefix: string) {
  return `${prefix}${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
}

export function Sphere({ size = 64, opacity = 1, style }: ShapeProps) {
  const id = useGradientId('sphere');
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      style={[baseStyle.shape, style]}
      pointerEvents="none"
      accessible={false}
      aria-hidden
    >
      <Defs>
        <RadialGradient id={id} cx="32%" cy="26%" r="78%">
          <Stop offset="0" stopColor="#C7C6FF" />
          <Stop offset="1" stopColor={colors.lavender} />
        </RadialGradient>
      </Defs>
      <Circle cx="32" cy="32" r="27" fill={`url(#${id})`} opacity={opacity} />
    </Svg>
  );
}

export function SoftCube({ size = 64, opacity = 1, style }: ShapeProps) {
  const id = useGradientId('cube');
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      style={[baseStyle.shape, style]}
      pointerEvents="none"
      accessible={false}
      aria-hidden
    >
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={colors.lavender} />
          <Stop offset="1" stopColor={colors.primary} />
        </LinearGradient>
      </Defs>
      <Rect x="12" y="12" width="40" height="40" rx="11" fill={`url(#${id})`} opacity={opacity} />
    </Svg>
  );
}

export function Ring({ size = 64, opacity = 1, style }: ShapeProps) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      style={[baseStyle.shape, style]}
      pointerEvents="none"
      accessible={false}
      aria-hidden
    >
      <Circle cx="32" cy="32" r="23" fill="none" stroke={colors.lavender} strokeWidth={9} opacity={opacity} />
    </Svg>
  );
}

export function Arch({ size = 64, opacity = 1, style }: ShapeProps) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      style={[baseStyle.shape, style]}
      pointerEvents="none"
      accessible={false}
      aria-hidden
    >
      <Path
        d="M12 54 V32 a20 20 0 0 1 40 0 V54 H46 V32 a10 10 0 0 0 -20 0 V54 Z"
        fill={colors.primary}
        opacity={opacity}
      />
    </Svg>
  );
}

export function Capsule({ size = 64, opacity = 1, style }: ShapeProps) {
  const id = useGradientId('capsule');
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      style={[baseStyle.shape, style]}
      pointerEvents="none"
      accessible={false}
      aria-hidden
    >
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={colors.primary} />
          <Stop offset="1" stopColor={colors.lavender} />
        </LinearGradient>
      </Defs>
      <Rect x="8" y="22" width="48" height="20" rx="10" fill={`url(#${id})`} opacity={opacity} />
    </Svg>
  );
}

export function Triangle({ size = 64, opacity = 1, style }: ShapeProps) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      style={[baseStyle.shape, style]}
      pointerEvents="none"
      accessible={false}
      aria-hidden
    >
      <Path d="M32 8 L58 54 H6 Z" fill={colors.primary} opacity={opacity} />
    </Svg>
  );
}

/**
 * Full supplied Alif signature artwork: sphere, rotated cube, ring, arch,
 * capsule and triangle. Decorative only; never placed over data or video.
 */
export function SignatureArt({ width = 180, style }: { width?: number; style?: StyleProp<ViewStyle> }) {
  const cubeId = useGradientId('sigCube');
  const sphereId = useGradientId('sigSphere');
  const ringId = useGradientId('sigRing');
  const triangleId = useGradientId('sigTriangle');
  const height = (width * 155) / 340;
  return (
    <Svg
      width={width}
      height={height}
      viewBox="0 0 340 155"
      style={[baseStyle.shape, style]}
      pointerEvents="none"
      accessible={false}
      aria-hidden
    >
      <Defs>
        <LinearGradient id={cubeId} x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0" stopColor={colors.lavender} />
          <Stop offset="1" stopColor={colors.primary} />
        </LinearGradient>
        <RadialGradient id={sphereId} cx="30%" cy="25%" r="80%">
          <Stop offset="0" stopColor="#C7C6FF" />
          <Stop offset="1" stopColor={colors.lavender} />
        </RadialGradient>
        <LinearGradient id={ringId} x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0" stopColor={colors.lavender} />
          <Stop offset="1" stopColor={colors.primary} />
        </LinearGradient>
        <LinearGradient id={triangleId} x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0" stopColor={colors.lavender} />
          <Stop offset="1" stopColor={colors.primary} />
        </LinearGradient>
      </Defs>
      <Circle cx="55" cy="35" r="26" fill={`url(#${sphereId})`} />
      <Rect
        x="145"
        y="8"
        width="52"
        height="52"
        rx="13"
        fill={`url(#${cubeId})`}
        transform="rotate(-15 171 34)"
      />
      <Circle cx="285" cy="35" r="20" stroke={`url(#${ringId})`} strokeWidth="14" fill="none" />
      <Path
        d="M30 145 V113 A25 25 0 0 1 80 113 V145 H64 V113 A9 9 0 0 0 46 113 V145Z"
        fill={colors.deep}
      />
      <Rect
        x="136"
        y="109"
        width="70"
        height="29"
        rx="14.5"
        fill={colors.lavender}
        opacity={0.45}
        stroke={colors.lavender}
        transform="rotate(-20 171 123)"
      />
      <Path
        d="M257 143 L285 92 L313 143Z"
        fill={`url(#${triangleId})`}
        stroke={colors.primary}
        strokeWidth="3"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/** A quiet square composition for empty states and card corners. */
export function GeometricCluster({ size = 96, style }: ShapeProps) {
  const cubeId = useGradientId('clusterCube');
  const sphereId = useGradientId('clusterSphere');
  const ringId = useGradientId('clusterRing');
  const triangleId = useGradientId('clusterTriangle');
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 96 96"
      style={[baseStyle.shape, style]}
      pointerEvents="none"
      accessible={false}
      aria-hidden
    >
      <Defs>
        <RadialGradient id={sphereId} cx="30%" cy="25%" r="80%">
          <Stop offset="0" stopColor="#C7C6FF" />
          <Stop offset="1" stopColor={colors.lavender} />
        </RadialGradient>
        <LinearGradient id={cubeId} x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0" stopColor={colors.lavender} />
          <Stop offset="1" stopColor={colors.primary} />
        </LinearGradient>
        <LinearGradient id={ringId} x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0" stopColor={colors.lavender} />
          <Stop offset="1" stopColor={colors.primary} />
        </LinearGradient>
        <LinearGradient id={triangleId} x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0" stopColor={colors.lavender} />
          <Stop offset="1" stopColor={colors.primary} />
        </LinearGradient>
      </Defs>
      <Circle cx="19" cy="19" r="13" fill={`url(#${sphereId})`} opacity={0.9} />
      <Rect
        x="32"
        y="31"
        width="32"
        height="32"
        rx="9"
        fill={`url(#${cubeId})`}
        transform="rotate(-15 48 47)"
      />
      <Circle cx="76" cy="20" r="12" stroke={`url(#${ringId})`} strokeWidth="8" fill="none" />
      <Path
        d="M12 90 V73 A14 14 0 0 1 40 73 V90 H33 V73 A7 7 0 0 0 19 73 V90Z"
        fill={colors.deep}
      />
      <Rect
        x="52"
        y="69"
        width="38"
        height="15"
        rx="7.5"
        fill={colors.lavender}
        opacity={0.45}
        stroke={colors.lavender}
        transform="rotate(-20 71 76)"
      />
      <Path
        d="M62 93 L78 66 L94 93Z"
        fill={`url(#${triangleId})`}
        stroke={colors.primary}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

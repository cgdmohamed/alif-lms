import { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop, Svg } from 'react-native-svg';

export type StatusArtworkState = 'success' | 'pending' | 'failed' | 'passed' | 'retry';

type ArtworkProps = { width?: number; height?: number };

/** Artwork supplied as success/pending/failed/passed/retry SVGs, inlined for web + native. */
export function StatusArtwork({
  status = 'success',
  width,
  height,
}: { status?: StatusArtworkState } & ArtworkProps) {
  if (status === 'pending') return <PendingArtwork width={width} height={height} />;
  if (status === 'failed') return <FailedArtwork width={width} height={height} />;
  if (status === 'passed') return <PassedArtwork width={width} height={height} />;
  if (status === 'retry') return <RetryArtwork width={width} height={height} />;
  return <SuccessArtwork width={width} height={height} />;
}

function SuccessArtwork({ width = 240, height = 150 }: ArtworkProps) {
  return (
    <Svg width={width} height={height} viewBox="0 0 240 150">
      <Defs>
        <RadialGradient id="alifSuccessGlow">
          <Stop stopColor="#e3dfff" stopOpacity={1} />
          <Stop offset="1" stopColor="#ffffff" stopOpacity={1} />
        </RadialGradient>
        <LinearGradient id="alifSuccessTrophy" x1="0" y1="0" x2="1" y2="1">
          <Stop stopColor="#8e7fff" stopOpacity={1} />
          <Stop offset="1" stopColor="#4834ee" stopOpacity={1} />
        </LinearGradient>
      </Defs>
      <Ellipse cx={120} cy={75} rx={112} ry={73} fill="url(#alifSuccessGlow)" />
      <Circle cx={120} cy={74} r={53} fill="#efecff" stroke="#ded7ff" />
      <Circle cx={120} cy={74} r={40} fill="url(#alifSuccessTrophy)" />
      <G stroke="#ffffff" strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" fill="none">
        <Path d="M105 49H135V67C135 87 105 87 105 67Z" />
        <Path d="M105 54H96V62Q96 75 106 75M135 54H144V62Q144 75 134 75M120 82V96M108 97H132" />
      </G>
      <Rect x={53} y={31} width={5} height={13} rx={2} fill="#6551ff" transform="rotate(-20 53 31)" />
      <Rect x={177} y={39} width={5} height={13} rx={2} fill="#9e91ff" transform="rotate(25 177 39)" />
      <Rect x={57} y={107} width={5} height={13} rx={2} fill="#45baf4" transform="rotate(35 57 107)" />
      <Rect x={187} y={105} width={5} height={13} rx={2} fill="#6551ff" transform="rotate(-25 187 105)" />
      <Rect x={90} y={12} width={5} height={13} rx={2} fill="#9e91ff" transform="rotate(30 90 12)" />
      <Rect x={158} y={132} width={5} height={13} rx={2} fill="#45baf4" transform="rotate(50 158 132)" />
      <Path d="M39 69L43 79L53 83L43 87L39 97L35 87L25 83L35 79Z" fill="#afa4ff" />
      <Path d="M198 57L201 64L208 67L201 70L198 77L195 70L188 67L195 64Z" fill="#8c7aff" />
      <Circle cx={75} cy={135} r={3} fill="#b4a9ff" />
      <Circle cx={167} cy={15} r={4} fill="#48baf4" />
    </Svg>
  );
}

function PendingArtwork({ width = 144, height = 112.5 }: ArtworkProps) {
  return (
    <Svg width={width} height={height} viewBox="0 0 160 125">
      <Circle cx={80} cy={62} r={54} fill="#f0edff" />
      <Circle cx={80} cy={62} r={42} fill="#e4dfff" />
      <Rect x={49} y={23} width={60} height={80} rx={10} fill="#9385ff" />
      <Rect x={55} y={18} width={57} height={78} rx={9} fill="#ffffff" stroke="#a69aff" strokeWidth={1.5} />
      <Rect x={70} y={13} width={27} height={12} rx={5} fill="#5742ed" />
      <Path d="M67 40H99M67 50H95M67 60H86M67 70H80" stroke="#d2cdf7" strokeWidth={4} strokeLinecap="round" fill="none" />
      <Circle cx={111} cy={86} r={23} fill="#4b36f0" stroke="#ffffff" strokeWidth={4} />
      <Path d="M111 74V86L120 92" stroke="#ffffff" strokeWidth={3} strokeLinecap="round" fill="none" />
      <Circle cx={28} cy={37} r={4} fill="#a596ff" />
      <Circle cx={132} cy={29} r={6} fill="#c4baff" />
      <Rect x={29} y={94} width={9} height={9} rx={3} fill="#7e6aff" transform="rotate(15 33 98)" />
    </Svg>
  );
}

function FailedArtwork({ width = 144, height = 112.5 }: ArtworkProps) {
  return (
    <Svg width={width} height={height} viewBox="0 0 160 125">
      <Circle cx={80} cy={62} r={54} fill="#fff4f2" />
      <Circle cx={80} cy={62} r={42} fill="#ffe6e2" />
      <Rect x={47} y={27} width={63} height={75} rx={10} fill="#f1b5af" />
      <Rect x={53} y={21} width={63} height={75} rx={10} fill="#ffffff" stroke="#e9b6b3" strokeWidth={1.5} />
      <Path d="M66 40H102M66 51H96M66 62H85M66 73H83" stroke="#efd3d1" strokeWidth={4} strokeLinecap="round" fill="none" />
      <Circle cx={112} cy={86} r={23} fill="#e36a67" stroke="#ffffff" strokeWidth={4} />
      <Path d="M105 79L119 93M119 79L105 93" stroke="#ffffff" strokeWidth={3.5} strokeLinecap="round" />
      <Circle cx={28} cy={39} r={5} fill="#eaa29d" />
      <Circle cx={131} cy={24} r={4} fill="#f4bdb6" />
      <Path d="M29 92L34 100M37 92L28 100" stroke="#df9994" strokeWidth={3} strokeLinecap="round" />
    </Svg>
  );
}

function PassedArtwork({ width = 144, height = 112.5 }: ArtworkProps) {
  return (
    <Svg width={width} height={height} viewBox="0 0 160 125">
      <Circle cx={80} cy={62} r={54} fill="#eefaf4" />
      <Circle cx={80} cy={62} r={43} fill="#dbf4e6" />
      <Path d="M58 79L51 113L73 101L82 113L87 79M83 79L94 113L104 100L121 108L107 77" fill="#77cba0" />
      <Circle cx={80} cy={56} r={34} fill="#3eae7a" stroke="#b7e8ce" strokeWidth={7} />
      <Circle cx={80} cy={56} r={25} fill="#269c66" />
      <Path d="M67 56L76 65L94 46" fill="none" stroke="#ffffff" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
      <Rect x={28} y={31} width={4} height={10} rx={2} fill="#6cc795" transform="rotate(-20 28 31)" />
      <Rect x={129} y={36} width={4} height={10} rx={2} fill="#6cc795" transform="rotate(30 129 36)" />
      <Rect x={30} y={83} width={4} height={10} rx={2} fill="#6cc795" transform="rotate(30 30 83)" />
      <Rect x={130} y={93} width={4} height={10} rx={2} fill="#6cc795" transform="rotate(-20 130 93)" />
      <Rect x={110} y={13} width={4} height={10} rx={2} fill="#6cc795" transform="rotate(40 110 13)" />
      <Path d="M44 13L47 20L54 23L47 26L44 33L41 26L34 23L41 20Z" fill="#89d6ab" />
    </Svg>
  );
}

function RetryArtwork({ width = 144, height = 112.5 }: ArtworkProps) {
  return (
    <Svg width={width} height={height} viewBox="0 0 160 125">
      <Circle cx={80} cy={62} r={54} fill="#fff7eb" />
      <Circle cx={80} cy={62} r={42} fill="#ffecd0" />
      <Path d="M45 33Q64 25 80 38Q96 25 115 33V88Q96 82 80 94Q64 82 45 88Z" fill="#efb96d" />
      <Path d="M48 28Q65 21 80 34Q95 21 112 28V80Q95 75 80 87Q65 75 48 80Z" fill="#ffffff" stroke="#e9c28b" strokeWidth={1.5} />
      <Path d="M80 35V87M56 41L71 45M56 51L71 55M89 45L104 41M89 55L104 51" stroke="#e8cba2" strokeWidth={3} strokeLinecap="round" />
      <Circle cx={112} cy={87} r={23} fill="#e5a13e" stroke="#ffffff" strokeWidth={4} />
      <Path d="M122 80A12 12 0 1 0 123 91M122 72V81H113" stroke="#ffffff" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <Circle cx={29} cy={37} r={4} fill="#eab66d" />
      <Circle cx={130} cy={22} r={5} fill="#f6d9af" />
    </Svg>
  );
}

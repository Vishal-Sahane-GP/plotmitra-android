import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, FeGaussianBlur, Filter, G, Text as SvgText } from 'react-native-svg';
import { fonts } from '@/lib/fonts';

type Props = {
  children: string;
  fontSize?: number;
  fontFamily?: string;
  /** Ink of the text before blurring: the design's dark value colour */
  color?: string;
  /** Blur strength, same meaning as CSS `filter: blur(Npx)` (design.html: 5) */
  blur?: number;
};

/**
 * Text drawn through a real Gaussian blur, as design.html does for locked values (`filter: blur(5px)`),
 * so it reads as a soft grey smudge. Drawn with react-native-svg's blur filter: React Native's own
 * `filter: blur` is Android 12+ only, and a text-shadow fake stays readable.
 *
 * The row keeps the height of a normal value line; the blur spills past it (as it does in the design).
 * Only ever pass sample text here, never the real value: it is in the drawing, so it must not be the
 * data the plan unlocks.
 */
export function BlurredText({ children, fontSize = 14, fontFamily = fonts.extrabold, color = '#14181f', blur = 5 }: Props) {
  const id = `blur${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const pad = blur * 3;                                      // room for the blur's fade on every side
  const lineHeight = Math.round(fontSize * 1.45);
  const textWidth = Math.ceil(children.length * fontSize * 0.62);
  const w = textWidth + pad * 2;
  const h = lineHeight + pad * 2;
  return (
    <View style={{ height: lineHeight, width: textWidth }} accessible accessibilityLabel="Locked">
      <Svg width={w} height={h} style={[styles.svg, { left: -pad, top: -pad }]} pointerEvents="none">
        <Defs>
          <Filter id={id} x="0" y="0" width={w} height={h} filterUnits="userSpaceOnUse">
            <FeGaussianBlur stdDeviation={blur} />
          </Filter>
        </Defs>
        <G filter={`url(#${id})`}>
          <SvgText x={pad} y={pad + Math.round(fontSize * 1.08)} fill={color} fontSize={fontSize} fontFamily={fontFamily}>
            {children}
          </SvgText>
        </G>
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  svg: { position: 'absolute' },
});

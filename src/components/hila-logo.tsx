import { Image } from 'expo-image';
import { type StyleProp, type ImageStyle } from 'react-native';

/** Hila's own logo (HS monogram, "HILA SHAPIRO", spoolie, "EYEBROWS ARTIST"), tinted to fit the background. */
const FULL = require('../../assets/brand/logo-full.png');
/** Just the HS monogram, for small places. */
const MARK = require('../../assets/brand/logo-mark.png');

/** The studio's brown, sampled from the original logo. */
export const BRAND_INK = '#684334';
/** Soft blush-white for the logo on the dark hero (echoes the logo's pink paper). */
export const LOGO_ON_DARK = '#F7E6E2';

export function HilaLogo({
  variant = 'full',
  width,
  color = BRAND_INK,
  style,
}: {
  variant?: 'full' | 'mark';
  width: number;
  color?: string;
  style?: StyleProp<ImageStyle>;
}) {
  const ratio = variant === 'full' ? 1052 / 910 : 795 / 510;
  return (
    <Image
      source={variant === 'full' ? FULL : MARK}
      tintColor={color}
      contentFit="contain"
      style={[{ width, height: width / ratio }, style]}
      accessibilityLabel="הילה שפירו – אמנית גבות"
      accessible
    />
  );
}

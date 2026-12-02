import { StyleSheet, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeInDown } from 'react-native-reanimated';

import { HilaLogo, LOGO_ON_DARK } from '@/components/hila-logo';
import { Txt } from '@/components/ui';
import { motion, spacing } from '@/theme';

export const STUDIO_NAME = process.env.EXPO_PUBLIC_STUDIO_NAME || 'הגבות של הילה';

/** Brand header of the sign-in and sign-up screens. */
export function AuthHero({ subtitle, compact, onDark }: { subtitle: string; compact?: boolean; onDark?: boolean }) {
  return (
    <View style={[styles.hero, compact && styles.compact]}>
      {onDark ? (
        <Animated.View entering={FadeIn.duration(motion.slow).easing(Easing.bezier(...motion.curve))}>
          <HilaLogo width={240} color={LOGO_ON_DARK} />
        </Animated.View>
      ) : (
        <HilaLogo variant="mark" width={compact ? 96 : 130} />
      )}
      <Animated.View entering={FadeInDown.delay(120).duration(motion.slow).easing(Easing.bezier(...motion.curve))}>
        <Txt variant={compact || onDark ? 'h2' : 'display'} weight="light" center color={onDark ? '#FFFFFF' : undefined}>
          {STUDIO_NAME}
        </Txt>
      </Animated.View>
      <Animated.View entering={FadeInDown.delay(200).duration(motion.slow).easing(Easing.bezier(...motion.curve))}>
        <Txt muted={!onDark} center color={onDark ? 'rgba(255,255,255,0.78)' : undefined}>
          {subtitle}
        </Txt>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: spacing.md, paddingTop: spacing.xxxl, paddingBottom: spacing.lg },
  compact: { paddingTop: spacing.xl, paddingBottom: spacing.sm, gap: spacing.sm },
});

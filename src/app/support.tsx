import { Ionicons } from '@expo/vector-icons';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { LegalPage, type LegalSection } from '@/components/legal-page';
import { Txt, type IconName } from '@/components/ui';
import { usePublicBusiness } from '@/hooks/use-public-business';
import { whatsappUrl } from '@/lib/links';
import { STUDIO } from '@/lib/studio';
import { colors, spacing } from '@/theme';

/** Support page — the "Support URL" for App Store Connect. Public, served on the web at /support. */
const BUSINESS_SLUG = process.env.EXPO_PUBLIC_BUSINESS_SLUG || 'hila-brows';

export default function Support() {
  const { data } = usePublicBusiness(BUSINESS_SLUG);
  const phone = data?.business.phone || STUDIO.phone;
  const name = data?.business.name || STUDIO.name;
  const channels: { icon: IconName; label: string; url: string }[] = [
    ...(STUDIO.instagram ? [{ icon: 'logo-instagram' as IconName, label: 'אינסטגרם', url: `https://instagram.com/${STUDIO.instagram}` }] : []),
    ...(phone
      ? [
          { icon: 'logo-whatsapp' as IconName, label: 'וואטסאפ', url: whatsappUrl(phone, `היי, אשמח לעזרה עם האפליקציה של ${name}`) },
          { icon: 'call-outline' as IconName, label: 'טלפון', url: `tel:${phone}` },
        ]
      : []),
  ];
  const sections: LegalSection[] = [    {
      title: 'איך קובעים תור?',
      body: 'נכנסים עם Google או Apple, בוחרים טיפול, יום ושעה, ומאשרים. אישור ותזכורות יגיעו כהתראה לטלפון.',
    },
    {
      title: 'איך מבטלים?',
      body: `ב״התורים שלי״ בוחרים את התור. עד ${STUDIO.cancelHours} שעות לפני: הזזה או ביטול ללא עלות. בין 24 לשעתיים לפני: אפשר להעביר לשעה אחרת באותו היום, וביטול כרוך בתשלום 50%. פחות משעתיים לפני: ביטול בתשלום 50%.`,
    },
    {
      title: 'לא מגיעות תזכורות',
      body: 'בודקים שההתראות של האפליקציה מופעלות בהגדרות הטלפון, ובאפליקציה: פרופיל ← תזכורות.',
    },
    {
      title: 'איך מוחקים את החשבון?',
      body: 'פרופיל ← מחיקת החשבון. המחיקה מסירה את השם, הטלפון וההערות, ומבטלת תורים עתידיים.',
    },
  ];
  return (
    <LegalPage
      header={
        channels.length ? (
          <View style={styles.channels}>
            {channels.map((c) => (
              <Pressable key={c.label} onPress={() => Linking.openURL(c.url)} accessibilityRole="link" accessibilityLabel={c.label} style={styles.channel}>
                <View style={styles.channelIcon}>
                  <Ionicons name={c.icon} size={24} color={colors.text} />
                </View>
                <Txt variant="small">{c.label}</Txt>
              </Pressable>
            ))}
          </View>
        ) : null
      }
      sections={sections}
      links={[
        { label: 'תנאי השימוש', href: '/terms' },
        { label: 'מדיניות הפרטיות', href: '/privacy' },
        { label: 'הצהרת נגישות', href: '/accessibility' },
        { label: 'מחיקת חשבון', href: '/delete-account' },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  channels: { flexDirection: 'row', justifyContent: 'center', gap: spacing.xl, paddingVertical: spacing.md },
  channel: { alignItems: 'center', gap: spacing.xs, minWidth: 64 },
  channelIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

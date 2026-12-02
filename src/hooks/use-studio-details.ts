import { usePublicBusiness } from '@/hooks/use-public-business';
import { formatPhone } from '@/lib/dates';
import { STUDIO } from '@/lib/studio';

const BUSINESS_SLUG = process.env.EXPO_PUBLIC_BUSINESS_SLUG || 'hila-brows';

/**
 * The studio's identity and contact details for the legal pages: the `EXPO_PUBLIC_STUDIO_*`
 * settings, with phone and address falling back to what the studio entered in "פרטי העסק".
 */
export function useStudioDetails() {
  const { data } = usePublicBusiness(BUSINESS_SLUG);
  const phone = STUDIO.phone || data?.business.phone || '';
  const address = STUDIO.address || data?.business.address || '';
  const name = data?.business.name || STUDIO.name;
  const operator = [STUDIO.legalName || name, STUDIO.businessId && `ע.מ. ${STUDIO.businessId}`, address].filter(Boolean).join(' · ');
  const contact = [STUDIO.email, phone && `⁦${formatPhone(phone)}⁩`].filter(Boolean).join(' · ');
  return { name, phone, address, email: STUDIO.email, operator, contact };
}

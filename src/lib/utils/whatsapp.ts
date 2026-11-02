export const WHATSAPP_PHONE_NUMBER = '923129980707';

export interface WhatsAppLinkOptions {
  pageName?: string;
  context?: string; // Optional plot or plan context
  phoneNumber?: string;
}

const PAGE_NAMES: Record<string, string> = {
  '/': 'Home',
  '/about': 'About Us',
  '/contact': 'Contact Us',
  '/location': 'Location',
  '/map': 'Master Plan Map',
  '/map-2': 'Master Plan Map',
  '/our-plans': 'Our Plans',
  '/events-and-media': 'Events & Media',
  '/legal-team': 'Legal Team',
  '/owners': 'Owners',
  '/marketing-sales-partner': 'Marketing & Sales Partner',
  '/software-developers': 'Software Developers',
  '/terms': 'Terms & Conditions',
  '/privacy': 'Privacy Policy',
  '/cookies': 'Cookies Policy',
  '/refund': 'Refund Policy',
  '/verify': 'Receipt Verification',
  '/society-members': 'Society Members',
  '/society-members/login': 'Member Portal Login',
  '/society-members/dashboard': 'Member Dashboard',
  '/society-members/payments': 'Member Payments',
  '/society-members/payments/receipts': 'Member Receipts',
  '/society-members/ledger': 'Member Ledger',
};

/**
 * Resolves a human-readable page name from the router pathname.
 */
export function getPageNameFromPath(pathname?: string | null): string {
  if (!pathname || pathname === '/') return 'Home';
  if (PAGE_NAMES[pathname]) return PAGE_NAMES[pathname];

  // If subpath e.g. /verify/PV-SLIP-2026-9264
  if (pathname.startsWith('/verify/')) return 'Receipt Verification';
  if (pathname.startsWith('/events/')) return 'Events & Media';

  // Normalize kebab-case path to Title Case: /our-plans -> Our Plans
  const clean = pathname.replace(/^\/+|\/+$/g, '');
  const segments = clean.split('/');
  return segments
    .map((s) => s.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()))
    .join(' - ');
}

/**
 * Builds a standardized WhatsApp link with pre-filled greeting message.
 * Format:
 * Assalam o Alaikum! I am visiting the Prime View Cooperative Housing Society website (<page name>) and would like more information.
 */
export function buildWhatsAppLink(options: WhatsAppLinkOptions = {}): string {
  const phone = (options.phoneNumber || WHATSAPP_PHONE_NUMBER).replace(/[^0-9]/g, '');
  const rawPageName = options.pageName || 'Home';
  
  const pageLabel = options.context ? `${rawPageName} - ${options.context.trim()}` : rawPageName;
  const message = `Assalam o Alaikum! I am visiting the Prime View Cooperative Housing Society website (${pageLabel}) and would like more information.`;

  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

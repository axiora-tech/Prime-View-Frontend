import { SOCIETY_CONTACT, WHATSAPP_PHONE_NUMBER } from "@/lib/constants/societyContact";

export interface SiteConfig {
  name: string;
  fullName: string;
  tagline: string;
  description: string;
  address: string;
  headOffice: string;
  siteOffice: string;
  location: string;
  phone: string;
  phones: string;
  whatsapp: string;
  email: string;
  facebookUrl: string;
  logoPath: string;
  brochurePath: string;
  coordinates?: {
    lat: number;
    lng: number;
    dms: string;
  };
  mapEmbedUrl?: string;
  directionsUrl?: string;
}

export const siteConfig: SiteConfig = {
  name: "Prime View",
  fullName: SOCIETY_CONTACT.name,
  tagline: "Your Land. Your Home. Your Future.",
  description: "At Prime View, you don't just get access to the best natural surroundings but also top-notch amenities designed for modern living. Our housing society offers 24/7 electricity, clean water, a reliable gas supply, an underground sewerage system, and wide, carpeted roads for smooth access.",
  address: SOCIETY_CONTACT.headOffice,
  headOffice: SOCIETY_CONTACT.headOffice,
  siteOffice: SOCIETY_CONTACT.siteOffice,
  location: "Abbottabad, Khyber Pakhtunkhwa, Pakistan",
  phone: "+92 312 9980707",
  phones: SOCIETY_CONTACT.phones,
  whatsapp: WHATSAPP_PHONE_NUMBER,
  email: SOCIETY_CONTACT.email,
  facebookUrl: "https://www.facebook.com/profile.php?id=61564242827062",
  logoPath: "/logo-trimmed.png",
  brochurePath: "/assets/hero/artboard-22x-100.webp",
  coordinates: {
    lat: 34.065722,
    lng: 73.196583,
    dms: '34°03\'56.6"N 73°11\'47.7"E',
  },
  mapEmbedUrl: "https://www.google.com/maps?q=34.065722,73.196583&z=17&output=embed",
  directionsUrl: "https://www.google.com/maps/dir/?api=1&destination=34.065722,73.196583",
};

export interface BioSection {
  heading: string;
  bullets: string[];
}

export interface TeamMemberProfile {
  id: string;
  name: string;
  title: string;
  role: string;
  email?: string;
  category: "Managing Committee" | "Marketing Partner" | "Legal Team" | "Society Members" | "Software Developers";
  photoPath: string | null;
  photoDiscovered: boolean;
  facebookUrl?: string;
  linkedinUrl?: string;
  twitterUrl?: string;
  instagramUrl?: string;
  bio?: string;
  bioBullets?: string[];
  bioSections?: BioSection[];
}

export type LeadershipMember = TeamMemberProfile;

export const executiveTeamProfiles: TeamMemberProfile[] = [
  // 1. Managing Committee & Owners (/owners)
  // Row 1: Liaqat Khan Jadoon, Dr. Roman Gul, Ahmed Nawaz Khan Jadoon
  {
    id: "mc-2",
    name: "Liaqat Khan Jadoon",
    title: "President",
    role: "Beneficial owner & Director",
    email: "info@primeview.pk",
    category: "Managing Committee",
    photoPath: "/new assests/team/team new/president.png",
    photoDiscovered: true,
    bio: "Liaqat Khan Jadoon serves as President of Prime View Co-Operative Housing Society Ltd. With a distinguished background in specialized operations, advanced tactical instruction, and engineering discipline, he provides strategic direction and steadfast governance to ensure Prime View remains a symbol of integrity and excellence.",
    bioBullets: [
      "Sky diver International",
      "Deep Sea Diver International",
      "Master in technique with all Kinds of small arms safeties",
      "Nuclear Biological Damage Control fire fighter :- Special operations Submarines Chief Engineer",
      "Jump master with all Kinds of Sky diving",
    ],
  },
  {
    id: "mc-5",
    name: "Dr. Roman Gul",
    title: "General Secretary",
    role: "Medical Professional / Businessman",
    email: "info@primeview.pk",
    category: "Managing Committee",
    photoPath: "/new assests/team/team new/secretary.png",
    photoDiscovered: true,
    bio: "Dr. Roman Gul is an accomplished Medical Professional and Businessman. Serving as the General Secretary of Prime View Cooperative Housing Society Abbottabad, he brings strong organizational governance across institutional healthcare and property development.",
    bioBullets: [
      "Medical Professional",
      "Managing Director — Holistic Health Curative",
      "Secretary — Prime View Cooperative Housing Society Abbottabad",
      "CEO — Roman Builders & Developers (Pvt.) Ltd.",
    ],
  },
  {
    id: "mc-3",
    name: "Ahmed Nawaz Khan Jadoon",
    title: "Vice President",
    role: "Businessman | Educationist | Media Professional | Political Leader",
    email: "info@primeview.pk",
    category: "Managing Committee",
    photoPath: "/new assests/team/team new/vice-president.jpeg",
    photoDiscovered: true,
    bio: "Ahmed Nawaz Khan Jadoon is a prominent Businessman, Educationist, Media Professional, and Political Leader serving as Vice President of Prime View Cooperative Housing Society, Abbottabad.",
    bioSections: [
      {
        heading: "Business & Professional Profile",
        bullets: [
          "Vice President — Prime View Cooperative Housing Society, Abbottabad",
          "CEO — Yaqoot International (Pvt.) Limited",
          "CEO — Dost Publications",
          "Publisher & Editor-in-Chief — Daily Hazara News Group of Newspapers",
          "Managing Director — City Public School Systems",
        ],
      },
      {
        heading: "Political Profile",
        bullets: [
          "Central General Secretary — Qaumi Watan Party (QWP)",
          "Former Candidate — MPA, PK-42",
        ],
      },
    ],
    bioBullets: [
      "Vice President — Prime View Cooperative Housing Society, Abbottabad",
      "CEO — Yaqoot International (Pvt.) Limited",
      "CEO — Dost Publications",
      "Publisher & Editor-in-Chief — Daily Hazara News Group of Newspapers",
      "Managing Director — City Public School Systems",
      "Central General Secretary — Qaumi Watan Party (QWP)",
      "Former Candidate — MPA, PK-42",
    ],
  },
  // Row 2: Chaudhary Mohsin Azad, Qazi Safeer Hashmi Qureshi
  {
    id: "mc-1",
    name: "Chaudhary Mohsin Azad",
    title: "Chairman",
    role: "CEO Nexus Builders | Group Director J7",
    email: "info@primeview.pk",
    category: "Managing Committee",
    photoPath: "/new assests/team/team new/chairman.png",
    photoDiscovered: true,
    bio: "Chaudhary Mohsin Azad serves as Chairman of Prime View Co-Operative Housing Society Ltd. With over 26 years of distinguished leadership in the construction and real estate industry, he has successfully delivered multiple landmark residential and commercial projects across Pakistan.",
    bioSections: [
      {
        heading: "Executive Leadership & Business Profile",
        bullets: [
          "Chairman — Prime View Cooperative Housing Society Ltd.",
          "Chairman — Perfect Concrete Solutions",
          "Group Director — J7 Group",
          "CEO — Nexus Builders",
          "Built several residential and commercial projects with 26 years of experience in this field",
          
          
        ],
      },
    ],
    bioBullets: [
      "Chairman — Prime View Cooperative Housing Society Ltd.",
      "Chairman — Perfect Concrete Solutions",
      "Group Director — J7 Group",
      "CEO — Nexus Builders",
      "Built several residential and commercial projects with 26 years of experience in this field",
      
    ],
  },
  {
    id: "mc-4",
    name: "Qazi Safeer Hashmi Qureshi",
    title: "Director Management",
    role: "Planning & operation",
    email: "info@primeview.pk",
    category: "Managing Committee",
    photoPath: "/new assests/team/team new/director.png",
    photoDiscovered: true,
    bio: "Qazi Safeer Hashmi Qureshi serves as Director Management of Prime View Co-Operative Housing Society Ltd. He spearheads strategic operational planning, administrative oversight, and on-ground project management to uphold prime execution standards.",
    bioBullets: [
      "Director Management — Prime View Cooperative Housing Society Ltd.",
      "Strategic Infrastructure Planning & Execution",
      "Society Operations & Administrative Oversight",
      "Liaison, Coordination & Corporate Governance",
    ],
  },

  // 2. Marketing & Sales Partners (/marketing-sales-partner)
  {
    id: "mkt-1",
    name: "Muhammad Aleem",
    title: "Exclusive Marketing & Sales Partner",
    role: "CEO-Sign Marketing",
    email: "info@primeview.pk",
    category: "Marketing Partner",
    photoPath: "/new assests/team/team new/Muhammad aleem.png",
    photoDiscovered: true,
  },
  {
    id: "mkt-2",
    name: "Malik Kamran Munir",
    title: "Exclusive Marketing & Sales Partner",
    role: "Director-Sign Marketing",
    email: "info@primeview.pk",
    category: "Marketing Partner",
    photoPath: "/new assests/team/team new/Malik kamaran munir.png",
    photoDiscovered: true,
  },
  {
    id: "mkt-3",
    name: "Huzaifa Zahid",
    title: "Marketing & Sales Partner",
    role: "Hz markings SMC Pvt Ltd",
    email: "info@primeview.pk",
    category: "Marketing Partner",
    photoPath: "/new assests/team/team new/Huzaifa Zahid.png",
    photoDiscovered: true,
  },

  // 3. Legal Team (/legal-team)
  {
    id: "leg-1",
    name: "Justice (R) Arshad Manzoor Khan",
    title: "Director Legal",
    role: "Legal Counsel & Director",
    email: "info@primeview.pk",
    category: "Legal Team",
    photoPath: "/new assests/team/team new/Justice (R) Arshad Manzoor Khan.png",
    photoDiscovered: true,
  },
  {
    id: "leg-2",
    name: "Raja Gulfam Kayani",
    title: "Advocate & Legal Counsel",
    role: "Advocate & Legal Counsel",
    email: "info@primeview.pk",
    category: "Legal Team",
    photoPath: "/new assests/team/team new/Advocate Raja Gulfam Kiani.png",
    photoDiscovered: true,
    bio: "Raja Gulfam oversees advisory, compliance, and financial management at Roman Builders & Developers. With deep domain knowledge in financial planning, statutory compliances, and strategic oversight, he ensures every project meets rigorous institutional standards and regulatory integrity.",
    bioBullets: [
      "Advocate & Legal Counsel",
    ],
  },
];

export const membershipCriteriaList: string[] = [
  "Should be of more than 18 years of age, unless he/she is a minor nominee of a deceased member.",
  "Must possess good moral character.",
  "Purchase at least one share.",
  "Has applied for membership or his/her membership is approved, as a nominee or legal representative of deceased member.",
  "Is in accordance with the directions issued by the Prime View Co-operative Housing Society Ltd Hazara Division Amendend by-Laws, & Co-operative Society Act 1925 Amended 2020 & Co-operative societies rules 1927, from time to time.",
];

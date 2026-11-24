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
  category: "Managing Committee" | "Marketing Partner" | "Legal Team" | "Society Members" | "Software Developers" | "Engineering & Development";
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
    email: "president@primeview.pk",
    category: "Managing Committee",
    photoPath: "/new assests/team/team new/president.jpeg",
    photoDiscovered: true,
    bio: "Liaqat Khan Jadoon is a dynamic business leader and Executive Director of Roman Builders & Developers (Private) Limited, bringing strategic leadership and extensive expertise in real estate development, town planning, construction, regulatory approvals, and project commercialization. With a strong command of sales and marketing, he plays a pivotal role in driving business growth and advancing real estate ventures. A retired Navy SEAL commando with distinguished national and international achievements in skydiving, sailing, and allied disciplines, he embodies strategic vision, operational excellence, discipline, and decisive leadership.",
    bioBullets: [
      "Executive Director — Roman Builders & Developers (Pvt.) Ltd.",
      "Business Leader — Real Estate Development",
      "Strategic Leader — Town Planning & Construction",
      "Leader — Regulatory Approvals & Project Commercialization",
      "Leader — Sales & Marketing and Business Growth",
    ],
  },
  {
    id: "mc-5",
    name: "Dr. Roman Gul",
    title: "General Secretary",
    role: "Medical Professional / Businessman",
    email: "secretary@primeview.pk",
    category: "Managing Committee",
    photoPath: "/new assests/team/team new/secretary.jpeg",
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
    email: "vp@primeview.pk",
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
    email: "chairman@primeview.pk",
    category: "Managing Committee",
    photoPath: "/new assests/team/team new/chairman.jpeg",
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
    email: "director@primeview.pk",
    category: "Managing Committee",
    photoPath: "/new assests/team/team new/director.jpeg",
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
    title: "Marketing & Sales Partner",
    role: "CEO-Sign Marketing",
    email: "info@primeview.pk",
    category: "Marketing Partner",
    photoPath: "/new assests/team/team new/Muhammad aleem.jpeg",
    photoDiscovered: true,
  },
  {
    id: "mkt-4",
    name: "Ahmed Ali Syed",
    title: "Marketing and Sales Partner",
    role: "Marketing Director, Roman Builders & Developers (Pvt.) Ltd.",
    email: "info@primeview.pk",
    category: "Marketing Partner",
    photoPath: "/new assests/team/team new/ahmedalisyed.webp",
    photoDiscovered: true,
    bioBullets: [
      "Marketing Director",
    ],
  },
  {
    id: "mkt-2",
    name: "Malik Kamran Munir",
    title: "Marketing & Sales Partner",
    role: "Director-Sign Marketing",
    email: "info@primeview.pk",
    category: "Marketing Partner",
    photoPath: "/new assests/team/team new/Malik kamaran munir.jpeg",
    photoDiscovered: true,
  },
  {
    id: "mkt-3",
    name: "Huzaifa Zahid",
    title: "Marketing & Sales Partner",
    role: "Hz markings SMC Pvt Ltd",
    email: "info@primeview.pk",
    category: "Marketing Partner",
    photoPath: "/new assests/team/team new/Huzaifa Zahid.jpeg",
    photoDiscovered: true,
  },
  {
    id: "mkt-5",
    name: "Dr. Shakeel Ahmed",
    title: "Marketing & Sales Partner",
    role: "Roman Builders and Developers (Pvt.) Ltd.",
    email: "info@primeview.pk",
    category: "Marketing Partner",
    photoPath: "/new assests/team/team new/dr shakeel.jpeg",
    photoDiscovered: true,
    bioBullets: [
      "Marketing & Sales Partner",
    ],
  },

  // 3. Legal Team (/legal-team)
  {
    id: "leg-2",
    name: "Raja Gulfam",
    title: "Advisory, Compliance and Financial Management",
    role: "Advisory, Compliance and Financial Management",
    email: "info@primeview.pk",
    category: "Legal Team",
    photoPath: "/new assests/team/team new/Advocate Raja Gulfam Kiani.jpeg",
    photoDiscovered: true,
    bio: "Raja Gulfam oversees advisory, compliance, and financial management at Roman Builders & Developers. With deep domain knowledge in financial planning, statutory compliances, and strategic oversight, he ensures every project meets rigorous institutional standards and regulatory integrity.",
    bioBullets: [
      "Advisory, Compliance and Financial Management",
    ],
  },

  // 4. Engineering & Development (/engineering-development)
  {
    id: "eng-1",
    name: "Engr. Waqar Ahmad",
    title: "Civil Engineer",
    role: "Roman Builders and Developers (Pvt.) Ltd.",
    email: "info@primeview.pk",
    category: "Engineering & Development",
    photoPath: "/new assests/team/team new/waqar.jpeg",
    photoDiscovered: true,
    bioBullets: [
      "Civil Engineer",
    ],
  },
  {
    id: "eng-2",
    name: "Engr. Salman Qamar Sandhu",
    title: "Civil Engineer",
    role: "Roman Builders and Developers (Pvt.) Ltd.",
    email: "info@primeview.pk",
    category: "Engineering & Development",
    photoPath: "/new assests/team/team new/engr salman.jpeg",
    photoDiscovered: true,
    bioBullets: [
      "Land Survey",
      "Topographic Survey",
      "Town Planning & Designing",
      "2D & 3D House Plan",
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

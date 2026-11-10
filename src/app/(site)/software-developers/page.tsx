import React from "react";
import Image from "next/image";
import { TeamBentoGrid } from "@/components/sections/TeamBentoGrid";
import { TeamMemberProfile } from "@/data/team";


export const metadata = {
  title: "Software Developer and Engineer - PrimeView Cooperative Housing Society Abt",
  description: "Meet the software development team that built the Prime View Cooperative Housing Society website.",
};

export default function SoftwareDevelopersPage() {
  const devTeamList: TeamMemberProfile[] = [
    {
      id: "dev-umer-liaqat",
      name: "Umer Liaqat",
      title: "Founder & CEO",
      role: "Founder & CEO",
      email: "info@primeview.pk",
      category: "Software Developers",
      bio: "As the visionary behind the platform, Umer directs the strategic growth and technical foundation of the company. Leveraging his deep expertise in software engineering and modern tech stacks, he architects scalable, innovative solutions that bring the core vision to life and drive the business forward.",
      photoPath: "/new assests/client-update-nov/dev-umer-liaqat.webp",
      photoDiscovered: true,
      linkedinUrl: "https://www.linkedin.com/in/umer-liaqat",
    },
    {
      id: "dev-hassan-ali",
      name: "Hassan Ali",
      title: "Chief Technology Officer & Senior Software Developer",
      role: "Chief Technology Officer & Senior Software Developer",
      email: "info@primeview.pk",
      category: "Software Developers",
      bio: "Hassan spearheads the technological roadmap and structural architecture of the platform. Combining executive leadership with hands-on engineering, he oversees the development of robust backend systems and advanced integrations, ensuring a secure, high-performance digital environment.",
      photoPath: "/new assests/client-update-nov/dev-hassan-ali-v2.webp",
      photoDiscovered: true,
      linkedinUrl: "https://www.linkedin.com/in/hassan-ali-mashwani-940bb62b0",
    },
    {
      id: "dev-aalyan-mughal",
      name: "Aalyan Mughal",
      title: "Chief Operating Officer & Chief Marketing Officer",
      role: "Chief Operating Officer & Chief Marketing Officer",
      email: "info@primeview.pk",
      category: "Software Developers",
      bio: "Aalyan seamlessly bridges technical execution with overarching business goals. By overseeing both daily platform operations and strategic market outreach, he ensures that core features are delivered efficiently and resonate powerfully with the target audience.",
      photoPath: "/new assests/client-update-nov/dev-aalyan-mughal.webp",
      photoDiscovered: true,
      linkedinUrl: "https://www.linkedin.com/in/allayan-mughal-2a4b09299/",
    },
    {
      id: "dev-taifoor-farid",
      name: "Taifoor Farid",
      title: "Chief Product Officer & Requirement Engineer",
      role: "Chief Product Officer & Requirement Engineer",
      email: "info@primeview.pk",
      category: "Software Developers",
      bio: "Taifoor champions the product lifecycle from initial concept to final deployment. By meticulously translating complex technical requirements into intuitive, premium user experiences, he ensures the platform remains optimized, engaging, and perfectly aligned with user needs.",
      photoPath: "/new assests/client-update-nov/dev-taifoor-farid.webp",
      photoDiscovered: true,
      linkedinUrl: "https://www.linkedin.com/in/taifoorfarid/",
    },
  ];

  return (
    <div className="bg-[#F8F7F5] text-[#151914] min-h-screen">
      {/* ── HERO HEADER ── */}
      <div className="relative pt-28 sm:pt-36 pb-16 sm:pb-20 lg:pb-24 px-6 sm:px-8 lg:px-12 text-center overflow-hidden w-full">
        {/* Hero Background */}
        <div className="absolute inset-0 z-0">
          <Image
            src="/new assests/our plan assests/hero background.jpeg?v=2"
            alt="Prime View Developers Hero Background"
            fill
            priority
            className="object-cover object-center"
            sizes="100vw"
          />
          {/* Gradient */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'linear-gradient(to bottom, rgba(0,0,0,0.35) 0%, rgba(0,0,0,0.15) 45%, rgba(248,247,245,0.7) 80%, #F8F7F5 100%)',
            }}
          />
        </div>

        <div className="relative z-10 max-w-4xl mx-auto space-y-4">
          <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl text-white tracking-tight font-bold leading-[1.05] uppercase drop-shadow-[0_2px_16px_rgba(0,0,0,0.85)]">
            Software Developer and Engineer
          </h1>
          <p className="text-white/90 text-sm sm:text-base font-medium drop-shadow-[0_1px_8px_rgba(0,0,0,0.8)] tracking-wide max-w-2xl mx-auto leading-relaxed">
            The Technology & Engineering Team Behind the Prime View Platform
          </p>
        </div>
      </div>

      <div className="pb-20 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 -mt-6 sm:-mt-8 lg:-mt-10">
        {/* Bento Grid */}
        <TeamBentoGrid members={devTeamList} />
      </div>

    </div>
  );
}

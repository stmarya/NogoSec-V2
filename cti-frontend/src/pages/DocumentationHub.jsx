import React from "react";
import {
  BookOpenIcon,
  CircleStackIcon,
  ServerStackIcon,
  ComputerDesktopIcon,
  ShieldCheckIcon,
  RocketLaunchIcon,
  WrenchScrewdriverIcon,
} from "@heroicons/react/24/outline";

const sections = [
  {
    key: "overview",
    title: "Overview",
    desc: "Ringkasan arsitektur, stack, dan panduan cepat memahami sistem.",
    icon: BookOpenIcon,
    docs: ["docs/README.md", "docs/DOCUMENTATION_STANDARD.md"],
  },
  {
    key: "backend",
    title: "Backend / API",
    desc: "Dokumentasi endpoint, auth, RBAC, partner API, dan flow backend.",
    icon: ServerStackIcon,
    docs: [
      "docs/backend/BACKEND_DOCUMENTATION.md",
      "docs/backend/PARTNER_API.md",
      "docs/backend/PARTNER_API_RUNBOOK.md",
    ],
  },
  {
    key: "frontend",
    title: "Frontend",
    desc: "Panduan halaman frontend, alur interaksi user, dan struktur UI.",
    icon: ComputerDesktopIcon,
    docs: ["docs/frontend/FRONTEND_DOCUMENTATION.md"],
  },
  {
    key: "security",
    title: "Security",
    desc: "Dokumentasi kontrol keamanan, hardening, dan troubleshooting access.",
    icon: ShieldCheckIcon,
    docs: [
      "docs/security/API_ENCRYPTION_JWE.md",
      "docs/security/LOGIN_SECURITY_FIXES.md",
    ],
  },
  {
    key: "features",
    title: "Features",
    desc: "Dokumen detail per fitur inti: CVE, MFA, login history, dan lainnya.",
    icon: CircleStackIcon,
    docs: [
      "docs/features/CVE_DETECTION.md",
      "docs/features/EOL_DETECTION.md",
      "docs/features/MFA_TOTP.md",
    ],
  },
  {
    key: "deployment",
    title: "Deployment & Ops",
    desc: "Panduan deploy, update server, dan workflow operasional tim.",
    icon: RocketLaunchIcon,
    docs: [
      "docs/deployment/DEPLOYMENT.md",
      "docs/deployment/SERVER-UPDATE-GUIDE.md",
      "docs/workflows/QUICK-COMMANDS.md",
    ],
  },
];

export default function DocumentationHub() {
  const scrollToSection = (key) => {
    const el = document.getElementById(`doc-${key}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="p-4 md:p-6 lg:p-8 bg-zinc-50 dark:bg-zinc-950 min-h-screen">
      <div className="max-w-7xl mx-auto">
        <div className="mb-8 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 md:p-8 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="h-11 w-11 rounded-xl bg-blue-600/10 text-blue-600 dark:text-blue-300 flex items-center justify-center">
              <BookOpenIcon className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-2xl md:text-3xl font-bold text-zinc-900 dark:text-zinc-100">
                CTIAPP Documentation Hub
              </h1>
              <p className="mt-2 text-sm md:text-base text-zinc-600 dark:text-zinc-400 max-w-3xl">
                Halaman dokumentasi terpusat untuk memudahkan tim menemukan
                referensi teknis, runbook operasional, dan panduan implementasi.
              </p>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              ["6", "Doc Sections"],
              ["20+", "Tech Guides"],
              ["Backend", "Core Focus"],
              ["Ops", "Runbook Ready"],
            ].map(([n, l]) => (
              <div
                key={l}
                className="rounded-xl border border-zinc-200/70 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/70 p-4"
              >
                <div className="text-xl font-bold text-zinc-900 dark:text-zinc-100">
                  {n}
                </div>
                <div className="text-xs text-zinc-600 dark:text-zinc-400">
                  {l}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {sections.map((section) => {
            const Icon = section.icon;
            return (
              <button
                type="button"
                key={section.key}
                onClick={() => scrollToSection(section.key)}
                className="text-left rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-sm hover:shadow-md hover:border-blue-300/70 dark:hover:border-blue-500/40 transition"
              >
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-lg bg-blue-600/10 text-blue-600 dark:text-blue-300 flex items-center justify-center">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">
                    {section.title}
                  </h2>
                </div>
                <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  {section.desc}
                </p>
              </button>
            );
          })}
        </div>

        <div className="mt-8 space-y-4">
          {sections.map((section) => {
            const Icon = section.icon;
            return (
              <section
                key={section.key}
                id={`doc-${section.key}`}
                className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-sm"
              >
                <div className="flex items-center gap-3">
                  <div className="h-9 w-9 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 flex items-center justify-center">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                    {section.title}
                  </h3>
                </div>
                <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
                  {section.desc}
                </p>

                <div className="mt-4 rounded-xl border border-zinc-200/70 dark:border-zinc-800 overflow-hidden">
                  <div className="px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-zinc-600 dark:text-zinc-400 bg-zinc-50 dark:bg-zinc-900/70">
                    Reference Files
                  </div>
                  <ul className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
                    {section.docs.map((docPath) => (
                      <li
                        key={docPath}
                        className="px-4 py-2.5 text-sm text-zinc-800 dark:text-zinc-200 font-mono"
                      >
                        {docPath}
                      </li>
                    ))}
                  </ul>
                </div>
              </section>
            );
          })}
        </div>

        <div className="mt-8 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 text-sm text-zinc-600 dark:text-zinc-400 flex items-start gap-2">
          <WrenchScrewdriverIcon className="h-5 w-5 mt-0.5 shrink-0" />
          <span>
            Halaman ini adalah navigasi dokumentasi. File markdown tetap menjadi
            sumber kebenaran utama di folder <strong>docs/</strong>.
          </span>
        </div>
      </div>
    </div>
  );
}

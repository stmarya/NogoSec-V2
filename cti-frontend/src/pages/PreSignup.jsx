// src/pages/PreSignup.jsx
import React, { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Link } from "react-router-dom";
import { isAuthed } from "../services/auth";

// ---------- util: GA4 event tracker (dengan callback opsional) ----------
function track(eventName, params = {}, opts = {}) {
  if (typeof window !== "undefined" && typeof window.gtag === "function") {
    const eventParams = {
      ...params,
      event_callback:
        typeof opts.onDone === "function" ? opts.onDone : undefined,
    };
    window.gtag("event", eventName, eventParams);
    if (!eventParams.event_callback && typeof opts.onDone === "function") {
      setTimeout(opts.onDone, 0);
    }
  } else if (typeof opts.onDone === "function") {
    opts.onDone();
  }
}

// ---------- animation helpers ----------
function useFadeInUp() {
  const prefersReducedMotion = useReducedMotion();
  return prefersReducedMotion
    ? {
        initial: { opacity: 0 },
        whileInView: { opacity: 1 },
        viewport: { once: true, margin: "-80px" },
        transition: { duration: 0.2, ease: "linear" },
      }
    : {
        initial: { opacity: 0, y: 16 },
        whileInView: { opacity: 1, y: 0 },
        viewport: { once: true, margin: "-80px" },
        transition: { duration: 0.4, ease: "easeOut" },
      };
}

// ---------- simple icons (inline SVG, no extra deps) ----------
const CheckIcon = (props) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    {...props}
  >
    <path d="M20 6L9 17l-5-5" />
  </svg>
);
const ShieldIcon = (props) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    {...props}
  >
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
  </svg>
);
const ZapIcon = (props) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    {...props}
  >
    <path d="M13 2L3 14h7l-1 8 10-12h-7l1-8z" />
  </svg>
);
const ChartIcon = (props) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    {...props}
  >
    <path d="M3 3v18h18" />
    <path d="M7 13h2v5H7zM12 9h2v9h-2zM17 5h2v13h-2z" />
  </svg>
);

// ---------- Top Navigation ----------
function TopNav() {
  const [authed, setAuthed] = useState(false);
  useEffect(() => {
    try {
      setAuthed(Boolean(isAuthed()));
    } catch {
      setAuthed(false);
    }
  }, []);

  return (
    <header className="sticky top-0 z-40 backdrop-blur supports-[backdrop-filter]:bg-white/60 bg-white/80 border-b border-gray-100">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link to="/" className="flex items-center gap-2">
            <img
              src="/newlogo.png"
              style={{ objectFit: "contain" }}
              alt="Logo CTI App"
              className="h-8 w-8 object-contain"
            />
            <span className="sr-only">CTI App</span>
          </Link>
          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-6 text-sm text-gray-700"
          >
            <a href="#features" className="hover:text-gray-900">
              Fitur
            </a>
            <a href="#how" className="hover:text-gray-900">
              Alur Kerja
            </a>
            <a href="#integrations" className="hover:text-gray-900">
              Integrasi
            </a>
            <a href="#pricing" className="hover:text-gray-900">
              Harga
            </a>
            <a href="#faq" className="hover:text-gray-900">
              FAQ
            </a>
          </nav>
        </div>

        <div className="flex items-center gap-2">
          {!authed ? (
            <>
              <Link
                to="/login"
                onClick={() =>
                  track("cta_login_click", { cta_position: "topnav" })
                }
                className="hidden sm:inline-flex items-center rounded-lg border border-indigo-200 text-indigo-700 bg-white px-4 py-2 text-sm font-semibold hover:bg-indigo-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
              >
                Masuk
              </Link>
              <Link
                to="/register"
                onClick={() =>
                  track("cta_register_click", { cta_position: "topnav" })
                }
                className="inline-flex items-center rounded-lg bg-indigo-600 text-white px-4 py-2 text-sm font-semibold hover:bg-indigo-700 shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
              >
                Coba Gratis
              </Link>
            </>
          ) : (
            <>
              <Link
                to="/dashboard"
                className="inline-flex items-center rounded-lg border border-gray-200 bg-white text-gray-900 px-4 py-2 text-sm font-semibold hover:bg-gray-50"
              >
                Ke Dashboard
              </Link>
              <Link
                to="/logout"
                className="hidden sm:inline-flex items-center rounded-lg bg-rose-600 text-white px-4 py-2 text-sm font-semibold hover:bg-rose-700"
              >
                Logout
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

// ---------- Hero ----------
function Hero() {
  const fadeInUp = useFadeInUp();
  return (
    <section id="hero" className="relative overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-b from-indigo-600 via-indigo-600/90 to-indigo-700" />
      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-20 sm:py-28 text-white">
        <motion.h1
          {...fadeInUp}
          className="text-3xl sm:text-5xl font-bold tracking-tight"
        >
          Intelijen Ancaman yang Bisa Ditindaklanjuti
        </motion.h1>
        <motion.p
          {...fadeInUp}
          transition={{ ...fadeInUp.transition, delay: 0.05 }}
          className="mt-4 max-w-2xl text-base sm:text-lg opacity-90"
        >
          Pantau CVE, kebocoran data, dan indikator serangan — terhubung ke aset
          Anda, diprioritaskan otomatis, dan dikirim ke kanal tim Anda.
        </motion.p>
        <motion.div
          {...fadeInUp}
          transition={{ ...fadeInUp.transition, delay: 0.1 }}
          className="mt-8 flex flex-col sm:flex-row items-center gap-3"
        >
          <Link
            to="/login"
            onClick={() => track("cta_login_click", { cta_position: "hero" })}
            className="inline-flex items-center justify-center rounded-2xl bg-white text-indigo-700 font-semibold px-6 py-3 shadow-sm hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/80"
          >
            Masuk dengan Google
          </Link>
          <Link
            to="/demo"
            onClick={() => track("cta_demo_click", { cta_position: "hero" })}
            className="inline-flex items-center justify-center rounded-2xl border border-white/25 text-white font-semibold px-6 py-3 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70"
          >
            Lihat Demo
          </Link>
        </motion.div>
        <p className="mt-3 text-sm opacity-80">
          Tidak perlu kartu kredit. Demo berisi data contoh.
        </p>

        {/* Preview panel dengan gambar dashboard */}
        <div className="mt-12 rounded-2xl bg-white/5 ring-1 ring-white/15 backdrop-blur p-2">
          <div className="rounded-xl bg-white/10 aspect-[16/9] w-full overflow-hidden">
            <img
              src="/home.png"
              alt="Cuplikan Dashboard"
              className="w-full h-full object-contain rounded-xl bg-white"
              style={{ objectFit: "contain", background: "white" }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

// ---------- Social Proof ----------
function SocialProof() {
  return (
    <section aria-label="Dipercaya oleh" className="bg-white">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
        <p className="text-center text-sm text-gray-500">
          Dipercaya oleh tim keamanan di berbagai industri
        </p>
        <div className="mt-6 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-6 opacity-80">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-8 bg-gray-100 rounded" />
          ))}
        </div>
      </div>
    </section>
  );
}

// ---------- Problem & Solution ----------
function ProblemSolution() {
  const fadeInUp = useFadeInUp();
  return (
    <section className="bg-white" id="problem">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16">
        <div className="grid lg:grid-cols-2 gap-10 items-start">
          <motion.div {...fadeInUp}>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900">
              Kebisingan Tinggi, Sumber Daya Terbatas
            </h2>
            <p className="mt-4 text-gray-600">
              Alert membludak, konteks minim, dan SLA menuntut cepat. Tim
              kewalahan memisahkan sinyal dari noise.
            </p>
            <ul className="mt-6 space-y-3 text-gray-700">
              {[
                "Ribuan CVE tanpa prioritas aset",
                "IoC tak terhubung ke insiden nyata",
                "Laporan sulit ditindak & dibagikan",
              ].map((t) => (
                <li key={t} className="flex gap-2 items-start">
                  <CheckIcon className="mt-0.5 h-5 w-5 text-indigo-600" /> {t}
                </li>
              ))}
            </ul>
          </motion.div>
          <motion.div {...fadeInUp}>
            <div className="rounded-2xl border border-gray-200 p-6 bg-white shadow-sm">
              <h3 className="text-lg font-semibold text-gray-900">Solusi</h3>
              <p className="mt-2 text-gray-600">
                CTI App menghubungkan intelijen global dengan inventaris aset
                Anda, memprioritaskan secara otomatis, dan mengirim tindakan ke
                kanal tim (Slack/Telegram/Email).
              </p>
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
                {[
                  { Icon: ShieldIcon, label: "Konteks Aset" },
                  { Icon: ChartIcon, label: "Prioritas Otomatis" },
                  { Icon: ZapIcon, label: "Integrasi Cepat" },
                ].map(({ Icon, label }) => (
                  <div
                    key={label}
                    className="flex items-center gap-3 rounded-lg border border-gray-100 p-3"
                  >
                    <Icon className="h-5 w-5 text-indigo-600" />
                    <span className="text-sm font-medium text-gray-800">
                      {label}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-6">
                <Link
                  to="/register"
                  onClick={() =>
                    track("cta_register_click", { cta_position: "solution" })
                  }
                  className="inline-flex items-center rounded-lg bg-indigo-600 text-white px-4 py-2 text-sm font-semibold hover:bg-indigo-700"
                >
                  Mulai 14 Hari Gratis
                </Link>
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}

// ---------- Features Grid ----------
function FeaturesGrid() {
  const features = [
    {
      title: "CVE & Eksposur",
      desc: "Agregasi NVD, vendor, advisori; dihubungkan ke aset lokal.",
      Icon: ChartIcon,
    },
    {
      title: "Leaked Credential",
      desc: "Pantau dark web & paste; dapatkan notifikasi terarah.",
      Icon: ShieldIcon,
    },
    {
      title: "IoC & Kampanye",
      desc: "IP/domain/hash terbaru, otomatis dikelompokkan per kampanye.",
      Icon: ZapIcon,
    },
    {
      title: "Prioritas Berbasis Risiko",
      desc: "Skor gabungan: severity × eksposur aset × exploit aktif.",
      Icon: ChartIcon,
    },
    {
      title: "Alur Tindakan",
      desc: "Kirim ke Slack/Telegram/Email, buat tiket otomatis.",
      Icon: ZapIcon,
    },
    {
      title: "Laporan & Audit",
      desc: "Template laporan siap pakai dengan jejak audit.",
      Icon: ShieldIcon,
    },
  ];
  const fadeInUp = useFadeInUp();
  return (
    <section id="features" className="bg-white">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16">
        <motion.h2
          {...fadeInUp}
          className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900 text-center"
        >
          Fitur Utama
        </motion.h2>
        <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {features.map(({ title, desc, Icon }) => (
            <motion.div
              key={title}
              {...fadeInUp}
              className="rounded-2xl border border-gray-200 p-6 bg-white shadow-sm"
            >
              <Icon className="h-6 w-6 text-indigo-600" />
              <h3 className="mt-4 text-lg font-semibold text-gray-900">
                {title}
              </h3>
              <p className="mt-2 text-gray-600 text-sm">{desc}</p>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}

// ---------- How It Works ----------
function HowItWorks() {
  const steps = [
    {
      k: "Integrasi",
      d: "Hubungkan asset inventory & kanal tim (Google OAuth, Slack/Telegram).",
    },
    {
      k: "Koleksi & Korelasi",
      d: "Tarik CVE, IoC, kebocoran; hubungkan dengan aset & konteks.",
    },
    {
      k: "Prioritas & Tindakan",
      d: "Skor risiko otomatis; push notifikasi & buat tiket.",
    },
  ];
  const fadeInUp = useFadeInUp();
  return (
    <section id="how" className="bg-gray-50">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16">
        <motion.h2
          {...fadeInUp}
          className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900 text-center"
        >
          Bagaimana Cara Kerjanya
        </motion.h2>
        <ol className="mt-10 grid md:grid-cols-3 gap-6">
          {steps.map((s, i) => (
            <motion.li
              key={s.k}
              {...fadeInUp}
              className="rounded-2xl border border-gray-200 p-6 bg-white shadow-sm"
            >
              <div className="h-10 w-10 rounded-full bg-indigo-600 text-white flex items-center justify-center font-semibold">
                {i + 1}
              </div>
              <h3 className="mt-4 text-lg font-semibold text-gray-900">
                {s.k}
              </h3>
              <p className="mt-2 text-gray-600 text-sm">{s.d}</p>
            </motion.li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// ---------- Integrations strip ----------
function Integrations() {
  return (
    <section id="integrations" className="bg-white">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16">
        <div className="grid gap-8 lg:grid-cols-2 items-center">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900">
              Integrasi Cepat
            </h2>
            <p className="mt-3 text-gray-600">
              Gunakan OAuth Google untuk login, sambungkan Slack/Telegram untuk
              alur tindakan, dan impor aset dari CSV atau API.
            </p>
            <div className="mt-6 flex flex-wrap gap-2">
              {["Google", "Slack", "Telegram", "Email", "CSV", "API"].map(
                (t) => (
                  <span
                    key={t}
                    className="inline-flex items-center rounded-full bg-gray-100 text-gray-800 px-3 py-1 text-xs font-medium"
                  >
                    {t}
                  </span>
                )
              )}
            </div>
          </div>
          <div className="rounded-2xl border border-gray-200 p-6 bg-white shadow-sm h-full">
            <div className="aspect-[16/10] w-full bg-gray-50 rounded-xl overflow-hidden flex items-center justify-center">
              <img
                src="/Reputation.png"
                alt="Preview Integrasi"
                className="w-full h-full object-contain rounded-xl bg-white"
                style={{ objectFit: "contain", background: "white" }}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// ---------- Security & Compliance ----------
function Security() {
  return (
    <section className="bg-gray-50">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16">
        <div className="grid md:grid-cols-3 gap-6">
          {[
            {
              title: "Keamanan",
              desc: "Encryption in transit (TLS) & at rest (opsional). Role-based access.",
            },
            {
              title: "Privasi",
              desc: "Data tetap milik Anda. Kontrol retensi & penghapusan.",
            },
            {
              title: "Audit",
              desc: "Jejak audit untuk setiap tindakan & perubahan konfigurasi.",
            },
          ].map((c) => (
            <div
              key={c.title}
              className="rounded-2xl border border-gray-200 p-6 bg-white shadow-sm"
            >
              <ShieldIcon className="h-6 w-6 text-indigo-600" />
              <h3 className="mt-4 text-lg font-semibold text-gray-900">
                {c.title}
              </h3>
              <p className="mt-2 text-gray-600 text-sm">{c.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

// ---------- Pricing (teaser) ----------
function Pricing() {
  const plans = [
    {
      name: "Starter",
      price: "Gratis",
      desc: "Untuk evaluasi & tim kecil",
      points: ["Login Google", "Demo data", "Integrasi Telegram"],
    },
    {
      name: "Pro",
      price: "Hubungi kami",
      desc: "Untuk tim & produksi",
      points: ["Integrasi penuh", "Prioritas risiko", "Support"],
    },
  ];
  const fadeInUp = useFadeInUp();
  return (
    <section id="pricing" className="bg-white">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16">
        <motion.h2
          {...fadeInUp}
          className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900 text-center"
        >
          Harga yang Transparan
        </motion.h2>
        <div className="mt-10 grid md:grid-cols-2 gap-6">
          {plans.map((p) => (
            <motion.div
              key={p.name}
              {...fadeInUp}
              className="rounded-2xl border border-gray-200 p-6 bg-white shadow-sm"
            >
              <h3 className="text-lg font-semibold text-gray-900">{p.name}</h3>
              <p className="mt-1 text-2xl font-bold text-gray-900">{p.price}</p>
              <p className="mt-1 text-gray-600 text-sm">{p.desc}</p>
              <ul className="mt-4 space-y-2 text-sm text-gray-700">
                {p.points.map((pt) => (
                  <li key={pt} className="flex gap-2">
                    <CheckIcon className="h-5 w-5 text-indigo-600" />
                    {pt}
                  </li>
                ))}
              </ul>
              <div className="mt-6">
                {p.name === "Starter" ? (
                  <Link
                    to="/register"
                    onClick={() =>
                      track("cta_register_click", { cta_position: "pricing" })
                    }
                    className="inline-flex items-center rounded-lg bg-indigo-600 text-white px-4 py-2 text-sm font-semibold hover:bg-indigo-700"
                  >
                    Mulai Gratis
                  </Link>
                ) : (
                  <Link
                    to="/contact"
                    onClick={() =>
                      track("cta_contact_click", { cta_position: "pricing" })
                    }
                    className="inline-flex items-center rounded-lg bg-gray-900 text-white px-4 py-2 text-sm font-semibold hover:bg-black"
                  >
                    Hubungi Sales
                  </Link>
                )}
              </div>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}

// ---------- FAQ ----------
function Faq() {
  const items = [
    {
      q: "Apakah perlu kartu kredit untuk mencoba?",
      a: "Tidak. Anda bisa mencoba dengan data demo tanpa kartu kredit.",
    },
    {
      q: "Apakah bisa on‑prem?",
      a: "Bisa. Hubungi kami untuk opsi deployment privat.",
    },
    {
      q: "Apakah ada API?",
      a: "Ya. Seluruh data dapat diakses melalui API terautentikasi.",
    },
  ];
  const fadeInUp = useFadeInUp();
  return (
    <section id="faq" className="bg-white">
      <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 py-16">
        <motion.h2
          {...fadeInUp}
          className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900 text-center"
        >
          Pertanyaan Umum
        </motion.h2>
        <div className="mt-8 divide-y divide-gray-200 border rounded-2xl">
          {items.map((it, i) => (
            <details key={i} className="group open:bg-gray-50">
              <summary className="flex w-full cursor-pointer items-center justify-between px-5 py-4 text-left text-sm font-medium text-gray-900">
                {it.q}
                <span className="ml-4 text-gray-400 group-open:rotate-180 transition-transform">
                  ▾
                </span>
              </summary>
              <div className="px-5 pb-4 text-sm text-gray-700">{it.a}</div>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

// ---------- Closing CTA & Footer ----------
function ClosingCta() {
  return (
    <section className="bg-gradient-to-b from-indigo-700 to-indigo-800 text-white">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16 text-center">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
          Siap mengurangi kebisingan alert?
        </h2>
        <p className="mt-3 text-white/90">
          Mulai uji coba gratis dan lihat prioritas risiko bekerja otomatis.
        </p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <Link
            to="/register"
            onClick={() =>
              track("cta_register_click", { cta_position: "closing" })
            }
            className="inline-flex items-center justify-center rounded-2xl bg-white text-indigo-700 font-semibold px-6 py-3 shadow-sm hover:shadow-md"
          >
            Mulai Gratis
          </Link>
          <Link
            to="/demo"
            onClick={() => track("cta_demo_click", { cta_position: "closing" })}
            className="inline-flex items-center justify-center rounded-2xl border border-white/25 text-white font-semibold px-6 py-3 hover:bg-white/10"
          >
            Lihat Demo
          </Link>
        </div>
      </div>
      <footer className="border-t border-white/10">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 text-sm text-white/80 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div>© {new Date().getFullYear()} CTI App. All rights reserved.</div>
          <div className="flex items-center gap-4">
            <Link to="/privacy" className="hover:text-white">
              Privasi
            </Link>
            <Link to="/terms" className="hover:text-white">
              Ketentuan
            </Link>
            <a href="#top" className="hover:text-white">
              Kembali ke atas
            </a>
          </div>
        </div>
      </footer>
    </section>
  );
}

export default function PreSignup() {
  useEffect(() => {
    const main = document.getElementById("main-content");
    if (main) main.focus();
  }, []);

  return (
    <>
      {/* Skip link untuk a11y */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-white focus:text-indigo-700 focus:px-3 focus:py-2 focus:rounded-md focus:shadow"
      >
        Lompat ke konten utama
      </a>

      <main
        id="main-content"
        tabIndex={-1}
        className="min-h-screen bg-white text-gray-900"
      >
        <TopNav />
        <Hero />
        <SocialProof />
        <ProblemSolution />
        <FeaturesGrid />
        <HowItWorks />
        <Integrations />
        <Security />
        <Pricing />
        <Faq />
        <ClosingCta />
      </main>
    </>
  );
}

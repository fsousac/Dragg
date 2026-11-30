"use client";

import Image from "next/image";

import { LoginCard } from "@/components/auth/login-card";
import { useI18n } from "@/lib/i18n";

const FEATURES = [
  { icon: "💰", key: "income" },
  { icon: "🎯", key: "goals" },
  { icon: "📊", key: "reports" },
  { icon: "🔒", key: "control" },
  { icon: "🏷️", key: "smartCategories" },
  { icon: "🆓", key: "free" },
] as const;

type Translate = (key: string) => string;

function LandingHeader({ t }: { t: Translate }) {
  return (
    <header className="flex flex-col items-center gap-3 pt-12 pb-6 px-4">
      <Image
        src="/dragg-logo-wordmark.svg"
        alt="Dragg"
        width={140}
        height={40}
        priority
      />
      <p className="text-foreground/60 text-sm text-center">
        {t("landing.description")}
      </p>
    </header>
  );
}

function LandingFeatures({ t }: { t: Translate }) {
  return (
    <section
      aria-label={t("landing.featuresLabel")}
      className="max-w-4xl mx-auto px-4 py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6"
    >
      {FEATURES.map((f) => (
        <div
          key={f.key}
          className="rounded-xl border border-foreground/10 bg-foreground/5 p-5 flex flex-col gap-2"
        >
          <span className="text-2xl" aria-hidden="true">
            {f.icon}
          </span>
          <h2 className="font-semibold text-foreground text-sm">
            {t(`landing.feature.${f.key}.title`)}
          </h2>
          <p className="text-foreground/60 text-xs">
            {t(`landing.feature.${f.key}.description`)}
          </p>
        </div>
      ))}
    </section>
  );
}

function LandingFooter({ t }: { t: Translate }) {
  return (
    <footer className="text-center py-8 px-4 text-foreground/40 text-xs">
      <a
        href="https://github.com/fsousac/Dragg"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 rounded-sm underline transition-colors hover:text-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {/* lucide-react has no brand icons, so inline the GitHub mark */}
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          fill="currentColor"
          className="size-4"
        >
          <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
        </svg>
        GitHub · {t("landing.openSource")}
      </a>{" "}
      — {t("landing.license")}
    </footer>
  );
}

export function LandingContent() {
  const { t } = useI18n();

  return (
    <main className="min-h-screen bg-background text-foreground">
      <h1 className="sr-only">{t("landing.heading")}</h1>

      <LandingHeader t={t} />

      <div className="relative isolate flex min-h-0 items-center justify-center overflow-hidden px-4 py-10">
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(circle_at_20%_20%,rgba(34,197,94,0.18),transparent_28%),radial-gradient(circle_at_80%_18%,rgba(236,72,153,0.14),transparent_24%),radial-gradient(circle_at_50%_88%,rgba(249,115,22,0.12),transparent_28%)]" />
        <div className="absolute inset-x-0 top-0 -z-10 h-px bg-linear-to-r from-transparent via-green-400/60 to-transparent" />

        <LoginCard />
      </div>

      <LandingFeatures t={t} />

      <LandingFooter t={t} />
    </main>
  );
}

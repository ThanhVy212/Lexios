"use client";

import Link from "next/link";
import { useEffect, useState, type ComponentType } from "react";
import { Check, Copy, Info, Share, ShieldCheck, Smartphone, Sparkles, SquarePlus, Zap } from "lucide-react";
import { AppleLogo, SafariLogo } from "@/components/BrandIcons";
import { LogoMark } from "@/components/Logo";
import { useSettings } from "@/components/providers";
import { Badge, Button, Card } from "@/components/ui";

/* The guide artwork already carries the red highlight on the button the reader
   has to tap, so the shots are shown whole instead of being cropped. */
const SHARE_SHOT = "/assets/images/ios-dowload-step-1.jpg";
const HOME_SHOT = "/assets/images/ios-dowload-step-2.jpg";

export default function DownloadIosPage() {
  const { t } = useSettings();
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    // The address only exists in the browser, so it fills in after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(window.location.origin);
  }, []);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // In-app browsers can refuse the clipboard API; the field beside this
      // button stays selectable, so the link is still copyable by hand.
    }
  };

  const steps: Array<{
    // Mixes the Safari mark with lucide glyphs, so the slot is typed by props
    // rather than by one concrete icon component.
    icon: ComponentType<{ size?: number; className?: string }>;
    title: string;
    desc: string;
    image?: string;
    alt?: string;
  }> = [
    {
      icon: SafariLogo,
      title: t("download.step1Title"),
      desc: t("download.step1Desc"),
    },
    {
      icon: Share,
      title: t("download.step2Title"),
      desc: t("download.step2Desc"),
      image: SHARE_SHOT,
      alt: t("download.imageShareAlt"),
    },
    {
      icon: SquarePlus,
      title: t("download.step3Title"),
      desc: t("download.step3Desc"),
      image: HOME_SHOT,
      alt: t("download.imageHomeAlt"),
    },
  ];

  const benefits = [
    { icon: Smartphone, title: t("download.why1Title"), desc: t("download.why1Desc") },
    { icon: Zap, title: t("download.why2Title"), desc: t("download.why2Desc") },
    { icon: ShieldCheck, title: t("download.why3Title"), desc: t("download.why3Desc") },
  ];

  const copyButton = (
    <Button size="sm" variant="outline" onClick={copyLink} className="w-full justify-center sm:w-auto">
      {copied ? <Check size={14} /> : <Copy size={14} />}
      {copied ? t("download.copied") : t("download.copyLink")}
    </Button>
  );

  return (
    <div className="space-y-6">
      <header>
        <Badge tone="primary">
          <AppleLogo size={12} /> iOS
        </Badge>
        <h1 className="mt-3 max-w-3xl font-display text-3xl font-extrabold leading-tight text-ink text-balance sm:text-4xl">
          {t("download.title")}
        </h1>
        <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-muted">{t("download.subtitle")}</p>
        <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-mint-soft px-3 py-1 text-2xs font-extrabold text-[#178f86]">
          <Sparkles size={12} /> {t("download.stepsDesc")}
        </p>
      </header>

      <section>
        <h2 className="font-display text-xl font-extrabold text-ink">{t("download.stepsTitle")}</h2>
        <div className="mt-4 space-y-4">
          {steps.map((step, index) => {
            const StepIcon = step.icon;
            return (
              <Card key={step.title} className="overflow-hidden p-0">
                {/* Text first on phones, screenshot on the right once there is room. */}
                <div className="grid sm:grid-cols-[1fr_0.85fr]">
                  <div className="p-5 sm:p-6">
                    <span className="inline-flex items-center rounded-full bg-primary-soft px-2.5 py-1 text-2xs font-extrabold uppercase tracking-[0.14em] text-primary">
                      {t("download.step", { step: index + 1 })}
                    </span>
                    <h3 className="mt-3 flex items-start gap-2 font-display text-lg font-extrabold text-ink">
                      <StepIcon size={18} className="mt-0.5 shrink-0 text-primary" /> {step.title}
                    </h3>
                    <p className="mt-2 text-sm font-medium leading-relaxed text-muted">{step.desc}</p>

                    {index === 0 && (
                      <div className="mt-4">
                        <p className="text-2xs font-extrabold uppercase tracking-[0.14em] text-muted">
                          {t("download.step1Hint")}
                        </p>
                        <div className="mt-1.5 flex flex-col gap-2 sm:flex-row sm:items-center">
                          <input
                            readOnly
                            value={url}
                            onFocus={(event) => event.currentTarget.select()}
                            aria-label={t("download.step1Hint")}
                            className="h-10 w-full min-w-0 rounded-xl border border-line bg-cream px-3 font-bold text-ink outline-none focus:border-primary/40 focus:bg-paper sm:flex-1"
                          />
                          {copyButton}
                        </div>
                        <p className="mt-1.5 text-2xs font-semibold leading-relaxed text-muted/80">
                          {t("download.copyHint")}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-center bg-cream/70 p-4">
                    {step.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={step.image}
                        alt={step.alt}
                        loading="lazy"
                        draggable={false}
                        className="max-h-[26rem] w-auto max-w-full rounded-2xl border border-line bg-paper object-contain shadow-card"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-2.5 py-3 text-center">
                        <LogoMark size={54} />
                        <span className="flex items-center gap-1.5 text-2xs font-extrabold uppercase tracking-[0.18em] text-muted">
                          <SafariLogo size={14} /> Safari
                        </span>
                        <span className="flex items-center gap-1.5 rounded-full bg-paper px-3 py-1.5 text-2xs font-bold text-muted">
                          {url ? url.replace(/^https?:\/\//, "") : "lexio.app"}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <AppleLogo size={18} className="text-primary" />
            <h2 className="font-display text-lg font-extrabold text-ink">{t("download.whyTitle")}</h2>
          </div>
          <ul className="mt-4 space-y-2.5">
            {benefits.map(({ icon: Icon, title, desc }) => (
              <li key={title} className="flex items-start gap-3 rounded-2xl bg-cream/70 p-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                  <Icon size={16} />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-ink">{title}</p>
                  <p className="mt-0.5 text-xs font-medium leading-relaxed text-muted">{desc}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="border-sun/40 bg-sun-soft/50 p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <Info size={18} className="text-[#a67800]" />
            <h2 className="font-display text-lg font-extrabold text-ink">{t("download.noteTitle")}</h2>
          </div>
          <ul className="mt-3 space-y-2.5">
            {[t("download.note1"), t("download.note2"), t("download.note3")].map((note) => (
              <li key={note} className="flex items-start gap-2 text-xs font-semibold leading-relaxed text-[#8a6200]">
                <Check size={14} className="mt-0.5 shrink-0" /> {note}
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card className="bg-gradient-to-br from-[#211a36] to-[#3b2a6b] p-5 text-white sm:p-6">
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10">
            <AppleLogo size={22} className="text-sun" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-lg font-extrabold">{t("download.finalTitle")}</p>
            <p className="text-xs font-semibold leading-relaxed text-white/60">{t("download.finalDesc")}</p>
          </div>
        </div>
      </Card>
    </div>
  );
}

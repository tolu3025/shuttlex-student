import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";

type SplashSlide = {
  image: string;
  alt: string;
  title: string;
  subtitle: string;
};

const STUDENT_SLIDES: SplashSlide[] = [
  {
    image: "/splash/slide-1.jpg",
    alt: "Student campus essentials and ride-booking map on white marble",
    title: "Get started with ShuttleX",
    subtitle: "Hail fast, affordable rides anywhere across UNIOSUN.",
  },
  {
    image: "/splash/slide-2.jpg",
    alt: "University student hailing a campus ride on a sunlit walkway",
    title: "Pickups right at your faculty",
    subtitle: "Tap your pickup spot and watch your ride arrive in minutes.",
  },
  {
    image: "/splash/slide-3.jpg",
    alt: "Student holding smartphone tracking live campus ride arrival",
    title: "Photo-verified pickup spots",
    subtitle: "See real spot photos & videos, and pay with wallet or cash.",
  },
];

export function SplashSlideshow({ onDone }: { onDone: () => void }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % STUDENT_SLIDES.length);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [paused]);

  const current = STUDENT_SLIDES[index] ?? STUDENT_SLIDES[0]!;
  const isLast = index === STUDENT_SLIDES.length - 1;

  const handleContinue = () => {
    setPaused(true);
    if (isLast) {
      onDone();
    } else {
      setIndex((prev) => prev + 1);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[9999] flex flex-col bg-white overflow-hidden select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to ShuttleX Student"
    >
      {/* Top Hero Slideshow */}
      <div className="relative flex-1 w-full overflow-hidden bg-[#f6f6f6]">
        {STUDENT_SLIDES.map((slide, i) => {
          const active = i === index;
          return (
            <img
              key={slide.image}
              src={slide.image}
              alt={slide.alt}
              className={`absolute inset-0 h-full w-full object-cover object-center transition-all duration-700 ease-out ${
                active ? "opacity-100 scale-100" : "opacity-0 scale-105 pointer-events-none"
              }`}
            />
          );
        })}

        {/* Soft top-left light wash so stacked brand text stays crisp over photography */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-44 bg-gradient-to-b from-white/85 via-white/40 to-transparent"
        />

        {/* Top Bar: Stacked Brand Lockup + Skip Pill */}
        <div className="relative z-10 mx-auto flex w-full max-w-2xl items-start justify-between px-5 pt-6 sm:px-8 sm:pt-8">
          <div className="leading-[0.98] tracking-tight">
            <div className="text-[34px] sm:text-[38px] font-extrabold text-black">
              ShuttleX
            </div>
            <div className="text-[34px] sm:text-[38px] font-extrabold text-[#06C167]">
              Student
            </div>
          </div>

          <button
            type="button"
            onClick={onDone}
            className="rounded-full bg-white/95 px-4 py-1.5 text-sm font-semibold text-black shadow-sm backdrop-blur transition hover:bg-white active:scale-95"
          >
            Skip
          </button>
        </div>
      </div>

      {/* Bottom White Action Sheet */}
      <div className="relative z-10 bg-white px-5 pt-4 pb-7 sm:px-8 sm:pb-8 shadow-[0_-12px_32px_rgba(0,0,0,0.06)]">
        <div className="mx-auto w-full max-w-md">
          {/* Slide Progress Dots */}
          <div className="mb-3 flex items-center gap-1.5" role="tablist" aria-label="Onboarding slides">
            {STUDENT_SLIDES.map((slide, i) => {
              const active = i === index;
              return (
                <button
                  key={slide.image}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={`Slide ${i + 1}: ${slide.title}`}
                  onClick={() => {
                    setPaused(true);
                    setIndex(i);
                  }}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    active ? "w-6 bg-[#06C167]" : "w-1.5 bg-[#D4D4D8] hover:bg-[#A1A1AA]"
                  }`}
                />
              );
            })}
          </div>

          <h1 className="text-[24px] sm:text-[26px] font-extrabold tracking-tight text-black leading-tight">
            {current.title}
          </h1>
          <p className="mt-1 text-sm text-[#545454] leading-snug">
            {current.subtitle}
          </p>

          <button
            type="button"
            onClick={handleContinue}
            className="relative mt-5 flex h-14 w-full items-center justify-center rounded-lg bg-[#06C167] px-5 text-base font-semibold text-white transition hover:bg-[#05a858] active:scale-[0.99]"
          >
            <span>{isLast ? "Get started" : "Continue"}</span>
            <ArrowRight className="absolute right-5 h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
}

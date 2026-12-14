import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, ArrowLeft, Check } from "lucide-react";
import { Button } from "../../components/common/Button";
import { toast } from "../../store/toast.store";
import { withTypedAlias } from "../../utils/aliases";
import { applyPreset } from "../../constants/notifications";
import type { User } from "../../types";
import { TOTAL_STEPS } from "./constants";
import type { ProfileState } from "./types";
import { DialogueIntro } from "./DialogueIntro";
import { StepFeatures } from "./StepFeatures";
import { StepProfile } from "./StepProfile";
import { StepNotifications } from "./StepNotifications";
import { StepDone } from "./StepDone";

// ── Slide animation variants ───────────────────────────────────────────────────

function variants(direction: 1 | -1) {
  return {
    initial: { opacity: 0, x: direction * 40 },
    animate: { opacity: 1, x: 0, transition: { duration: 0.32, ease: [0.25, 0.46, 0.45, 0.94] } },
    exit: { opacity: 0, x: direction * -40, transition: { duration: 0.22, ease: [0.55, 0, 1, 0.45] } },
  };
}

interface OnboardingFlowProps {
  me: User | undefined;
  /**
   * Saves the answers. `skip` is "Sla over voor nu". If it rejects, the flow stays on the
   * last question; when it resolves, the done screen follows.
   */
  onFinish: (profile: ProfileState, skip: boolean) => Promise<void>;
  /** The label of the button on the done screen, and what it does. */
  doneLabel: string;
  onDone: () => void;
  /** Drawn on top of every screen: the admin preview's "nothing is saved" badge. */
  overlay?: ReactNode;
}

/**
 * The whole onboarding, from the dialogue to the done screen. The real page and the admin's
 * test screen both render this and differ only in what saving does and where "done" leads,
 * so what an admin tests is what a new member sees.
 */
export function OnboardingFlow({ me, onFinish, doneLabel, onDone, overlay }: OnboardingFlowProps) {
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [submitting, setSubmitting] = useState(false);

  const [profile, setProfile] = useState<ProfileState>({
    pronouns: "",
    bio: "",
    color: "",
    bannerColor: "",
    allowDm: true,
    aliases: [],
    aliasTyped: "",
    // The important ones are on to start with: with everything off, finishing this meant no reminders at all.
    notificationCategories: applyPreset("important", [], false),
  });

  // Nicknames an admin already gave this member are shown, and count.
  const prefilled = useRef(false);
  useEffect(() => {
    if (prefilled.current || !me?.aliases?.length) return;
    prefilled.current = true;
    setProfile((prev) => ({ ...prev, aliases: prev.aliases.length ? prev.aliases : me.aliases! }));
  }, [me?.aliases]);

  const aliases = withTypedAlias(profile.aliases, profile.aliasTyped);
  const hasAlias = aliases.length > 0;

  function goTo(next: number) {
    setDirection(next > step ? 1 : -1);
    setStep(next);
  }

  async function handleFinish(skip = false) {
    setSubmitting(true);
    try {
      await onFinish({ ...profile, aliases }, skip);
      setDirection(1);
      setStep(4);
    } catch (e) {
      // Most likely a nickname somebody else already has: back to where it can be changed.
      toast("error", e instanceof Error && e.message ? e.message : "Kon je profiel niet opslaan. Probeer het opnieuw.");
      goTo(2);
    } finally {
      setSubmitting(false);
    }
  }

  // step 0 = dialogue intro (full-screen, dark)
  if (step === 0) {
    return (
      <>
        {overlay}
        <DialogueIntro me={me} onDone={() => goTo(1)} />
      </>
    );
  }

  const stepContent = [
    null,
    <StepFeatures key="features" />,
    <StepProfile key="profile" state={profile} onChange={(p) => setProfile((prev) => ({ ...prev, ...p }))} />,
    <StepNotifications key="notifications" state={profile} onChange={(p) => setProfile((prev) => ({ ...prev, ...p }))} hasDiscord={!!me?.discord_id} />,
    <StepDone key="done" />,
  ];

  const isLastInputStep = step === 3;
  const isDoneStep = step === 4;
  const showProgress = step === 1 || step === 2 || step === 3;

  return (
    <div className="relative flex min-h-[100dvh] flex-col bg-paper pt-[env(safe-area-inset-top,0px)]">
      {overlay}

      {/* Progress bar */}
      {showProgress && (
        <div className="relative z-10 px-5 pt-5 pb-2">
          <div className="mx-auto max-w-sm">
            <div className="mb-2 flex items-center justify-between">
              <span className="section-label">
                Stap {step} van {TOTAL_STEPS - 1}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-line">
              <motion.div
                className="h-full rounded-full bg-ink"
                animate={{ width: `${(step / (TOTAL_STEPS - 1)) * 100}%` }}
                transition={{ duration: 0.4, ease: [0.25, 0.46, 0.45, 0.94] }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Step content */}
      <div className="relative z-10 flex-1 flex flex-col overflow-hidden">
        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-sm px-5 py-6">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={step}
                variants={variants(direction)}
                initial="initial"
                animate="animate"
                exit="exit"
              >
                {stepContent[step]}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        {/* Navigation */}
        <div
          className="relative z-10 border-t-1.5 border-line bg-paper px-5 py-4"
          style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom,0px))" }}
        >
          <div className="mx-auto max-w-sm space-y-2">
            <div className="flex items-center gap-3">
              {step > 1 && !isDoneStep && (
                <button
                  type="button"
                  onClick={() => goTo(step - 1)}
                  aria-label="Vorige stap"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-1.5 border-line bg-surface text-ink-2 transition-colors hover:border-ink-3 hover:text-ink"
                >
                  <ArrowLeft size={16} />
                </button>
              )}

              {isDoneStep ? (
                <motion.button
                  type="button"
                  className="btn-primary w-full"
                  onClick={onDone}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 0.6 }}
                >
                  {doneLabel}
                  <ArrowRight size={16} />
                </motion.button>
              ) : isLastInputStep ? (
                <Button
                  type="button"
                  disabled={!hasAlias}
                  loading={submitting}
                  onClick={() => handleFinish(false)}
                  className="flex-1"
                >
                  Opslaan &amp; afronden <Check size={16} />
                </Button>
              ) : (
                <button
                  type="button"
                  onClick={() => goTo(step + 1)}
                  disabled={step === 2 && !hasAlias}
                  className="btn-primary flex-1"
                >
                  Volgende <ArrowRight size={16} />
                </button>
              )}
            </div>

            {step === 2 && !hasAlias && <p className="text-center text-xs text-ink-3">Vul minstens één bijnaam in om verder te gaan.</p>}

            {isLastInputStep && (
              <div className="flex justify-center">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleFinish(true)}
                  className="min-h-11 px-3 py-3 text-xs text-ink-3 transition-colors hover:text-ink disabled:opacity-50"
                >
                  Sla over voor nu
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

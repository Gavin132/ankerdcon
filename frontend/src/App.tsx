import { Suspense, useEffect, useRef, useState } from "react";
import { RouterProvider } from "react-router-dom";
import { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { QUERY_CACHE_MAX_AGE, clearPersistedQueries, queryPersister, shouldPersistQuery } from "./lib/queryPersist";
import { AnimatePresence, MotionConfig } from "framer-motion";
import { router } from "./router";
import { ToastContainer } from "./components/common/Toast";
import { SplashScreen } from "./components/splash/SplashScreen";
import { ErrorBoundary } from "./components/common/ErrorBoundary";
import { ImpersonationBanner } from "./components/common/ImpersonationBanner";
import { OfflineBanner } from "./components/common/OfflineBanner";
import { ViewerBanner } from "./components/common/ViewerBanner";
import { ConfirmHost } from "./components/common/ConfirmHost";
import { captureInstallPrompt } from "./utils/install";
import { UpdateBanner } from "./components/layout/UpdateBanner";
import { useThemeStore } from "./store/theme.store";
import { useSplash } from "./hooks/useSplash";
import { usePendingStoryUploadsFlusher } from "./hooks/usePendingStoryUploads";

// Add these two imports!
import { supabase } from "./services/supabase";
import { useOfflineCache } from "./hooks/useOfflineCache";
import { useAuthStore, PENDING_LOGIN_REDIRECT_KEY, PENDING_DISCORD_LINK_KEY } from "./store/auth.store";
import { isMockMode } from "./lib/mockMode";
import { ApiError } from "./lib/api/client";
import { linkDiscordAccount } from "./services/users.service";
import { QUERY_KEYS } from "./constants";
import { toast } from "./store/toast.store";
import { LoadingSpinner } from "./components/common/LoadingSpinner";

// The browser offers to install the app through an event that fires once, early: catch it before anything renders.
captureInstallPrompt();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Don't retry on 401 — the axios interceptor already handles token refresh + one retry.
      // Retrying 401s here would just flood the backend with bad requests.
      retry: (failureCount, error) => {
        if (error instanceof ApiError && error.isUnauthorized) return false;
        return failureCount < 2;
      },
      retryDelay: (attempt) => Math.min(500 * 2 ** attempt, 8000),
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      staleTime: 30_000,
      // Must outlive the persisted cache: anything garbage-collected here is
      // dropped from localStorage too, and then there's nothing to show on the
      // next cold start.
      gcTime: QUERY_CACHE_MAX_AGE,
    },
    // A change made without reception fails at once and says so. The default holds it back and sends it whenever
    // the connection returns: the button keeps spinning and a sign-up happens behind the member's back.
    mutations: {
      networkMode: "always",
    },
  },
});

// Matches the top bar's background: --surface in light and dark (index.css).
const THEME_COLOR_LIGHT = "#FFFFFF";
const THEME_COLOR_DARK = "#141B20";

function ThemeSync() {
  const isDark = useThemeStore((s) => s.isDark);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);

    // Keep the Android status bar / browser toolbar color in sync with the
    // navbar. This tracks the app's actual active theme (including a manual
    // toggle), not just OS preference, so a `media` attribute alone wouldn't
    // be enough — it has to be updated at runtime.
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", isDark ? THEME_COLOR_DARK : THEME_COLOR_LIGHT);
  }, [isDark]);
  return null;
}

// Watches for Supabase auth state changes (Discord redirect, token refresh, sign-out).
// Uses onAuthStateChange exclusively for initialization to avoid a race condition where
// getSession() resolves before the OAuth hash is processed, returning null and causing
// a spurious redirect to /login right after the Discord callback.
function AuthSync() {
  const setAccessToken  = useAuthStore((s) => s.setAccessToken);
  const setInitialized  = useAuthStore((s) => s.setInitialized);

  useEffect(() => {
    // While impersonating, the store already has a minted token (restored
    // from sessionStorage at module init) and the real Supabase session is
    // still alive in the background — don't let it clobber the impersonated
    // one. Impersonation only starts/stops via a hard reload, so this flag
    // is stable for the lifetime of this effect.
    if (useAuthStore.getState().impersonating) {
      setInitialized();
      return;
    }
    // Mock mode (development only) is signed in already and has no Supabase session to listen to.
    if (isMockMode()) return;

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (session) {
        setAccessToken(session.access_token);

        // Only set right before a Discord OAuth redirect (see LoginForm) —
        // present here means we've just landed back from that round trip
        // and should restore the deep link instead of settling on the Hub.
        try {
          const pending = sessionStorage.getItem(PENDING_LOGIN_REDIRECT_KEY);
          if (pending) {
            sessionStorage.removeItem(PENDING_LOGIN_REDIRECT_KEY);
            router.navigate(pending, { replace: true });
          }
        } catch {
          // sessionStorage unavailable — nothing to restore
        }

        // Same round-trip problem, for linking a Discord identity onto an
        // already-signed-in account (see startDiscordLink in auth.service.ts).
        // Supabase's access token doesn't carry the newly-linked identity's
        // data itself, so this just tells the backend "go sync it" — the
        // backend independently re-fetches the real identity from Supabase.
        try {
          const pendingLink = sessionStorage.getItem(PENDING_DISCORD_LINK_KEY);
          if (pendingLink) {
            sessionStorage.removeItem(PENDING_DISCORD_LINK_KEY);
            linkDiscordAccount()
              .then(() => {
                queryClient.invalidateQueries({ queryKey: QUERY_KEYS.currentUser });
                toast("success", "Discord-account gekoppeld!");
              })
              .catch(() => {
                toast("error", "Koppelen van Discord is niet gelukt. Probeer het opnieuw via Instellingen.");
              });
          }
        } catch {
          // sessionStorage unavailable — nothing to sync
        }
      } else {
        setAccessToken(null);
        // Signed out elsewhere (another tab, a revoked session): the saved
        // query cache still holds this account's data, phone numbers and
        // location pings included.
        if (event === "SIGNED_OUT") clearPersistedQueries();
      }
      // INITIAL_SESSION fires once on subscription, after Supabase has processed
      // any OAuth hash/PKCE code in the URL — safe to mark as initialized here.
      if (event === 'INITIAL_SESSION') {
        setInitialized();
      }
    });

    return () => subscription.unsubscribe();
  }, [setAccessToken, setInitialized]);

  return null;
}

// On Android, an installed app backgrounded for a while can have its renderer
// frozen or discarded by the OS; resuming sometimes leaves the page in a dead
// state (blank/gray, no re-render) that nothing short of force-closing recovers
// from. Forcing a real reload after a long hidden period reproduces exactly
// what that force-close does, automatically.
const STALE_HIDDEN_MS = 5 * 60_000;

function StaleResumeGuard() {
  const hiddenAt = useRef<number | null>(null);

  useEffect(() => {
    function handleVisibilityChange() {
      if (document.hidden) {
        hiddenAt.current = Date.now();
        return;
      }
      // Never reload while offline: without a network the reload can only end
      // on a browser error page, and the app the user was just looking at is
      // gone. Coming back online is handled by the queries refetching.
      if (
        hiddenAt.current !== null &&
        Date.now() - hiddenAt.current > STALE_HIDDEN_MS &&
        navigator.onLine !== false
      ) {
        window.location.reload();
      }
      hiddenAt.current = null;
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, []);

  return null;
}

/** Keeps the data and pages on the device up to date, for when there is no reception. */
function OfflineCacheSync() {
  useOfflineCache();
  return null;
}

function SplashController() {
  const { visible, dismiss } = useSplash();
  return (
    <AnimatePresence>
      {visible && <SplashScreen key="splash" onDismiss={dismiss} />}
    </AnimatePresence>
  );
}

/**
 * Purely decorative (a few percent opacity), so it must never compete with
 * the real content for first paint — as the biggest image on the page it was
 * being picked as the LCP element. It mounts on the first interaction (which
 * also freezes the LCP measurement) or after a long fallback delay.
 */
function useAfterFirstInteraction(fallbackMs = 8000): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const events = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
    const go = () => {
      setReady(true);
      events.forEach((e) => window.removeEventListener(e, go));
      clearTimeout(timer);
    };
    const timer = setTimeout(go, fallbackMs);
    events.forEach((e) => window.addEventListener(e, go, { once: true, passive: true }));
    return () => {
      events.forEach((e) => window.removeEventListener(e, go));
      clearTimeout(timer);
    };
  }, [fallbackMs]);
  return ready;
}

function AppBackdrop() {
  const ready = useAfterFirstInteraction();
  if (!ready) return null;
  return (
    <div
      className="pointer-events-none fixed inset-0 overflow-hidden"
      style={{ zIndex: -1 }}
      aria-hidden="true"
    >
      {/* Mascot — large, bottom-right, partially clipped */}
      <img
        src="/assets/images/ankerd-mascotte.webp"
        alt=""
        width={760}
        height={771}

        decoding="async"
        draggable={false}
        className="absolute -bottom-12 -right-12 w-[380px] select-none opacity-watermark"
        style={{ transform: "rotate(6deg)" }}
      />
      {/* Nerd logo — smaller, top-left, softly rotated */}
      <img
        src="/assets/images/ankerd-nerd-logo.webp"
        alt=""
        width={400}
        height={400}

        decoding="async"
        draggable={false}
        className="absolute -top-10 -left-10 w-[200px] select-none opacity-watermark-small"
        style={{ transform: "rotate(-8deg)" }}
      />
    </div>
  );
}

/** Retries any story photos still queued from a previous, network-starved
 * upload attempt — see usePendingStoryUploads.ts. */
function PendingUploadsSync() {
  usePendingStoryUploadsFlusher();
  return null;
}

function RouteFallback() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-paper">
      <LoadingSpinner />
    </div>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      {/* Animations follow the device's "reduce motion" setting: transforms are skipped, fades stay. Nothing
          the app depends on may be an animation (the story timer is driven by hand for that reason). */}
      <MotionConfig reducedMotion="user">
      {/* Restores the last known data from localStorage before the first paint,
          so the app opens on real content and revalidates behind it instead of
          showing skeletons until the network answers. `buster` is the app
          version and build: a new release (even a hotfix that keeps the version number)
          never reads a cache shaped by the old one, which could crash it on start. */}
      <PersistQueryClientProvider
        client={queryClient}
        persistOptions={{
          persister: queryPersister,
          maxAge: QUERY_CACHE_MAX_AGE,
          buster: `${__APP_VERSION__}-${__BUILD_ID__}`,
          dehydrateOptions: { shouldDehydrateQuery: shouldPersistQuery },
        }}
      >
        <ThemeSync />
        <AuthSync /> {/* <- Dropped it right here! */}
        <StaleResumeGuard />
        <PendingUploadsSync />
        <OfflineCacheSync />
        <AppBackdrop />
        <UpdateBanner />
        <ImpersonationBanner />
        <OfflineBanner />
        <ViewerBanner />
        <Suspense fallback={<RouteFallback />}>
          <RouterProvider router={router} />
        </Suspense>
        <ToastContainer />
        <ConfirmHost />
        <SplashController />
      </PersistQueryClientProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
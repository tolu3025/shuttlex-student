import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { User } from "@supabase/supabase-js";
import {
  AlertTriangle,
  Banknote,
  Bike,
  CheckCircle2,
  ChevronDown,
  Clock,
  HelpCircle,
  KeyRound,
  LayoutList,
  LoaderCircle,
  LocateFixed,
  RefreshCw,
  ShieldCheck,
  UserRound,
  Wallet,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SplashSlideshow } from "@/components/student/splash-slideshow";
import { supabase } from "@/integrations/supabase/client";
import {
  CAMPUS_LANDMARKS,
  type CampusLandmark,
  calculateFareKobo,
  estimateDurationSeconds,
  haversineMeters,
  label,
  money,
  normalizePhone,
  phoneSchema,
} from "@/lib/student/model";
import {
  cancelStudentRide,
  confirmCashPayment,
  depositStudentWallet,
  estimateStudentRoute,
  getStudentState,
  initiateFlutterwaveDeposit,
  payPendingRide,
  repingStudentRide,
  requestStudentRide,
  searchStudentPlaces,
  verifyFlutterwaveDeposit,
} from "@/lib/student/student.functions";
import { StudentAuth } from "./auth";
import { StudentMap, type LatLng } from "./map";
import { SpotReferenceModal } from "./spot-reference";

interface PointSelection {
  label: string;
  latitude: number;
  longitude: number;
}

function pinStorageKey(rideId: string) {
  return `shuttlex-student-pin-${rideId}`;
}

export function StudentHome() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [showSignIn, setShowSignIn] = useState(false);
  const [showDeposit, setShowDeposit] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [depositAmount, setDepositAmount] = useState("1000");
  const [paymentMethod, setPaymentMethod] = useState<"wallet" | "cash">("wallet");
  const [view, setView] = useState<"ride" | "activity">("ride");
  const [splash, setSplash] = useState(false);

  useEffect(() => {
    try {
      if (window.sessionStorage.getItem("shuttlex_student_splash_seen") !== "1") {
        setSplash(true);
      }
    } catch {
      setSplash(true);
    }
  }, []);

  const dismissSplash = () => {
    setSplash(false);
    try {
      window.sessionStorage.setItem("shuttlex_student_splash_seen", "1");
    } catch {
      // Ignore storage errors
    }
  };

  const [pickup, setPickup] = useState<PointSelection | null>(() => {
    const first = CAMPUS_LANDMARKS[0];
    return first
      ? { label: first.name, latitude: first.latitude, longitude: first.longitude }
      : null;
  });
  const [destination, setDestination] = useState<PointSelection | null>(() => {
    const second = CAMPUS_LANDMARKS[1];
    return second
      ? { label: second.name, latitude: second.latitude, longitude: second.longitude }
      : null;
  });
  const [pickingMode, setPickingMode] = useState<"pickup" | "destination" | null>(null);
  const [inspectedSpot, setInspectedSpot] = useState<CampusLandmark | null>(null);
  const [searchField, setSearchField] = useState<"pickup" | "destination" | null>(null);
  const [placeQuery, setPlaceQuery] = useState("");
  const [placeResults, setPlaceResults] = useState<
    Array<{ label: string; subtitle?: string; latitude: number; longitude: number }>
  >([]);

  const [studentName, setStudentName] = useState("");
  const [studentPhone, setStudentPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [savedPin, setSavedPin] = useState<string | null>(null);

  const fetchState = useServerFn(getStudentState);
  const depositWallet = useServerFn(depositStudentWallet);
  const startFlwDeposit = useServerFn(initiateFlutterwaveDeposit);
  const verifyFlwDeposit = useServerFn(verifyFlutterwaveDeposit);
  const estimateRoute = useServerFn(estimateStudentRoute);
  const requestRide = useServerFn(requestStudentRide);
  const repingRide = useServerFn(repingStudentRide);
  const cancelRide = useServerFn(cancelStudentRide);
  const payPending = useServerFn(payPendingRide);
  const confirmCash = useServerFn(confirmCashPayment);
  const searchPlaces = useServerFn(searchStudentPlaces);

  function applyUserMetadata(u: User | null) {
    if (!u) return;
    const metaName =
      typeof u.user_metadata?.["full_name"] === "string" ? u.user_metadata["full_name"] : "";
    const metaPhone =
      typeof u.user_metadata?.["phone"] === "string" ? u.user_metadata["phone"] : "";
    if (metaName) setStudentName((prev) => prev || metaName);
    const phoneVal = u.phone || metaPhone;
    if (phoneVal) setStudentPhone((prev) => prev || phoneVal);
  }

  useEffect(() => {
    let cancelled = false;
    const syncAuth = async () => {
      const { data, error: authErr } = await supabase.auth.getUser();
      if (cancelled) return;
      const u = authErr ? null : data.user;
      setUser(u);
      setAuthLoading(false);
      applyUserMetadata(u);
    };
    void syncAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        setUser(null);
        setView("ride");
        setShowProfileMenu(false);
        queryClient.clear();
      } else if (["SIGNED_IN", "USER_UPDATED"].includes(event)) {
        const nextUser = session?.user ?? null;
        setUser(nextUser);
        applyUserMetadata(nextUser);
        setShowSignIn(false);
        void queryClient.invalidateQueries({ queryKey: ["student-state"] });
      }
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, []);

  const stateQuery = useQuery({
    queryKey: ["student-state", user?.id],
    queryFn: () => fetchState(),
    enabled: !!user,
    refetchInterval: (query) => (query.state.data?.activeRide?.rider_id ? 3000 : 10000),
    retry: 1,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["student-state", user?.id] });

  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel(`student-rides-${user.id}-${crypto.randomUUID()}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "rides",
          filter: `student_id=eq.${user.id}`,
        },
        () => void refresh(),
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user?.id]);

  const activeRide = stateQuery.data?.activeRide ?? null;
  const history = stateQuery.data?.history ?? [];
  const flutterwaveConfigured = stateQuery.data?.flutterwaveConfigured ?? false;

  // Handle Flutterwave redirect callback (?status=successful&tx_ref=...&transaction_id=...)
  useEffect(() => {
    if (!user) return;
    const params = new URLSearchParams(window.location.search);
    const status = params.get("status");
    const txRef = params.get("tx_ref");
    const transactionId = params.get("transaction_id");
    if (!txRef || !transactionId) return;

    window.history.replaceState({}, "", window.location.pathname);
    if (status !== "successful" && status !== "completed") {
      setError("Flutterwave deposit was not completed.");
      return;
    }

    setBusy(true);
    void verifyFlwDeposit({ data: { transactionId, txRef } })
      .then((res) => {
        setPaymentMethod("wallet");
        setInfo(
          res.alreadyCredited
            ? `Wallet balance: ${money(res.walletKobo)}.`
            : `Flutterwave deposit confirmed! Wallet balance: ${money(res.walletKobo)}.`,
        );
        return refresh();
      })
      .catch((e) => {
        setError(e instanceof Error ? e.message : "Unable to verify Flutterwave deposit.");
      })
      .finally(() => setBusy(false));
  }, [user?.id]);

  useEffect(() => {
    if (!activeRide) {
      setSavedPin(null);
      return;
    }
    try {
      const stored = localStorage.getItem(pinStorageKey(activeRide.id));
      if (stored) setSavedPin(stored);
    } catch {
      // Ignore storage errors
    }
  }, [activeRide?.id]);

  const routeFrom = activeRide
    ? { latitude: activeRide.pickup_lat, longitude: activeRide.pickup_lng }
    : pickup;
  const routeTo = activeRide
    ? { latitude: activeRide.destination_lat, longitude: activeRide.destination_lng }
    : destination;

  const routeQuery = useQuery({
    queryKey: [
      "student-route",
      routeFrom?.latitude,
      routeFrom?.longitude,
      routeTo?.latitude,
      routeTo?.longitude,
    ],
    queryFn: () => {
      if (!routeFrom || !routeTo) throw new Error("Select pickup and destination");
      return estimateRoute({
        data: {
          pickupLat: routeFrom.latitude,
          pickupLng: routeFrom.longitude,
          destinationLat: routeTo.latitude,
          destinationLng: routeTo.longitude,
        },
      });
    },
    enabled: !!user && !!routeFrom && !!routeTo,
    staleTime: 30000,
    retry: false,
  });

  const fallbackDistance =
    pickup && destination
      ? haversineMeters(pickup.latitude, pickup.longitude, destination.latitude, destination.longitude)
      : 0;
  const displayDistance = routeQuery.data?.distanceMeters ?? fallbackDistance;
  const displayDuration =
    routeQuery.data?.durationSeconds ?? estimateDurationSeconds(fallbackDistance);
  const displayFare = routeQuery.data?.fareKobo ?? calculateFareKobo(fallbackDistance);

  function useCurrentGpsForPickup() {
    if (!navigator.geolocation) {
      setError("Location services are unavailable in this browser.");
      return;
    }
    setLocating(true);
    setError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPickup({
          label: "My current location",
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        });
        setLocating(false);
      },
      () => {
        setLocating(false);
        setError("Unable to get your GPS location. Pick a campus landmark instead.");
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 10000 },
    );
  }

  function handleMapPick(coords: LatLng) {
    if (!pickingMode) return;
    const coordLabel = `Pinned (${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)})`;
    if (pickingMode === "pickup") {
      setPickup({ label: coordLabel, ...coords });
    } else {
      setDestination({ label: coordLabel, ...coords });
    }
    setPickingMode(null);
  }

  async function handlePlaceSearch(value: string) {
    setPlaceQuery(value);
    if (value.trim().length < 2) {
      setPlaceResults([]);
      return;
    }
    try {
      const res = await searchPlaces({ data: { query: value } });
      setPlaceResults(res.results);
    } catch {
      setPlaceResults([]);
    }
  }

  async function handleDeposit(useFlutterwave = false) {
    setError("");
    setInfo("");
    const parsed = Number(depositAmount);
    if (!Number.isFinite(parsed) || parsed < 100 || parsed > 50000) {
      setError("Enter a deposit amount between ₦100 and ₦50,000.");
      return;
    }
    setBusy(true);
    try {
      if (useFlutterwave) {
        const res = await startFlwDeposit({
          data: {
            amountNaira: parsed,
            redirectUrl: `${window.location.origin}/payment-success?amount_kobo=${Math.round(parsed * 100)}`,
          },
        });
        window.location.href = res.link;
        return;
      }
      const res = await depositWallet({ data: { amountNaira: parsed } });
      setShowDeposit(false);
      setPaymentMethod("wallet");
      setInfo(`Deposited ${money(parsed * 100)}. Wallet balance: ${money(res.walletKobo)}.`);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to complete deposit.");
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmCash(rideId: string, fareKobo?: number) {
    setError("");
    setInfo("");
    setBusy(true);
    try {
      await confirmCash({ data: { rideId } });
      await refresh();
      const qs = new URLSearchParams({ kind: "cash" });
      if (fareKobo !== undefined) qs.set("amount_kobo", String(fareKobo));
      void navigate({ to: `/payment-success?${qs.toString()}` as "/" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to confirm cash payment.");
    } finally {
      setBusy(false);
    }
  }

  async function handleOrderRide() {
    setError("");
    setInfo("");
    if (!pickup || !destination) {
      setError("Select both pickup and destination.");
      return;
    }
    if (
      Math.abs(pickup.latitude - destination.latitude) < 0.0002 &&
      Math.abs(pickup.longitude - destination.longitude) < 0.0002
    ) {
      setError("Pickup and destination cannot be the same spot.");
      return;
    }
    const cleanName = studentName.trim();
    if (cleanName.length < 2) {
      setError("Enter your name so your rider can identify you.");
      return;
    }
    const normalizedPhone = normalizePhone("+234", studentPhone);
    const validPhone = phoneSchema.safeParse(normalizedPhone);
    if (!validPhone.success) {
      setError("Enter a valid phone number (e.g. 08012345678).");
      return;
    }

    setBusy(true);
    try {
      const result = await requestRide({
        data: {
          pickup: pickup.label,
          destination: destination.label,
          pickupLat: pickup.latitude,
          pickupLng: pickup.longitude,
          destinationLat: destination.latitude,
          destinationLng: destination.longitude,
          studentName: cleanName,
          studentPhone: validPhone.data,
          paymentMethod,
        },
      });
      try {
        localStorage.setItem(pinStorageKey(result.rideId), result.pin);
      } catch {
        // Ignore storage errors
      }
      setSavedPin(result.pin);
      setInfo(
        result.offeredCount > 0
          ? `Pinged ${result.offeredCount} online rider${result.offeredCount === 1 ? "" : "s"}!`
          : "Ride requested. Waiting for an online rider to come available.",
      );
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not place ride request.");
    } finally {
      setBusy(false);
    }
  }

  async function handleReping() {
    if (!activeRide) return;
    setBusy(true);
    setError("");
    setInfo("");
    try {
      const res = await repingRide({ data: { rideId: activeRide.id } });
      setInfo(
        res.offeredCount > 0
          ? `Pinged ${res.offeredCount} online rider${res.offeredCount === 1 ? "" : "s"}!`
          : "No riders online right now. Try again in a moment.",
      );
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to ping riders.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePayPending(rideId: string, fareKobo: number) {
    setError("");
    setInfo("");
    if (walletKobo < fareKobo) {
      setDepositAmount(String(Math.max(100, Math.ceil((fareKobo - walletKobo) / 100))));
      setShowDeposit(true);
      setError(`Deposit at least ${money(fareKobo - walletKobo)} to settle this ride.`);
      return;
    }
    setBusy(true);
    try {
      await payPending({ data: { rideId } });
      await refresh();
      const qs = new URLSearchParams({ kind: "ride", amount_kobo: String(fareKobo) });
      void navigate({ to: `/payment-success?${qs.toString()}` as "/" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to process pending payment.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel() {
    if (!activeRide) return;
    setBusy(true);
    setError("");
    setInfo("");
    try {
      await cancelRide({ data: { rideId: activeRide.id } });
      setInfo("Ride cancelled.");
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to cancel ride.");
    } finally {
      setBusy(false);
    }
  }

  const rider = stateQuery.data?.rider ?? null;
  const hasAssignedRider =
    !!activeRide?.rider_id &&
    ["ACCEPTED", "ARRIVING_AT_PICKUP", "ARRIVED_AT_PICKUP", "IN_PROGRESS"].includes(
      activeRide.status,
    );
  const riderLocation: LatLng | null =
    hasAssignedRider && rider && rider.latitude !== null && rider.longitude !== null
      ? { latitude: rider.latitude, longitude: rider.longitude }
      : null;
  const targetLocation: LatLng | null = hasAssignedRider && activeRide
    ? activeRide.status === "IN_PROGRESS"
      ? { latitude: activeRide.destination_lat, longitude: activeRide.destination_lng }
      : { latitude: activeRide.pickup_lat, longitude: activeRide.pickup_lng }
    : null;
  const riderDistanceMeters =
    riderLocation && targetLocation
      ? haversineMeters(
          riderLocation.latitude,
          riderLocation.longitude,
          targetLocation.latitude,
          targetLocation.longitude,
        )
      : null;

  const mapPickup: LatLng | null = activeRide
    ? { latitude: activeRide.pickup_lat, longitude: activeRide.pickup_lng }
    : pickup;
  const mapDestination: LatLng | null = activeRide
    ? { latitude: activeRide.destination_lat, longitude: activeRide.destination_lng }
    : destination;

  const walletKobo = stateQuery.data?.walletKobo ?? 0;
  const walletTransactions = stateQuery.data?.walletTransactions ?? [];
  const hasEnoughBalance = paymentMethod === "cash" || walletKobo >= displayFare;
  const onlineRidersCount = stateQuery.data?.onlineRidersCount ?? 0;
  const completedRides = history.filter((r) =>
    ["COMPLETED", "PAYMENT_CONFIRMED", "COMPLETED_PENDING_PAYMENT"].includes(r.status),
  );
  const totalSpentKobo = completedRides.reduce((sum, r) => sum + (r.fare_kobo || 0), 0);
  const totalRidesCount = history.length + (activeRide ? 1 : 0);
  const displayName =
    studentName ||
    (typeof user?.user_metadata?.["full_name"] === "string"
      ? user.user_metadata["full_name"]
      : "ShuttleX Student");

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {splash && <SplashSlideshow onDone={dismissSplash} />}
      {/* Uber-style Top Navigation Bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-8">
        <div className="flex items-center gap-6">
          <button
            type="button"
            className="text-xl font-extrabold tracking-tight text-slate-900"
            onClick={() => setView("ride")}
          >
            Shuttle<span className="text-primary">X</span>
          </button>
          <button
            type="button"
            onClick={() => setView("ride")}
            className={`flex h-14 items-center gap-1.5 border-b-2 px-1 text-sm font-semibold transition-colors ${
              view === "ride"
                ? "border-slate-900 text-slate-900"
                : "border-transparent text-slate-500 hover:text-slate-900"
            }`}
          >
            <Bike size={15} />
            Ride
          </button>
        </div>

        <div className="relative flex items-center gap-2">
          {user ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                className={`rounded-full text-xs font-semibold ${
                  view === "activity" ? "bg-slate-100 text-slate-900" : "text-slate-700"
                }`}
                onClick={() => {
                  setView((v) => (v === "activity" ? "ride" : "activity"));
                  setShowProfileMenu(false);
                }}
              >
                <LayoutList size={15} />
                Activity
              </Button>
              <button
                type="button"
                aria-label="Open student profile menu"
                className="flex items-center gap-1 rounded-full bg-slate-100 p-1.5 pr-2.5 text-slate-800 hover:bg-slate-200"
                onClick={() => setShowProfileMenu((v) => !v)}
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-300 text-slate-700">
                  <UserRound size={15} />
                </span>
                <ChevronDown size={14} />
              </button>

              {showProfileMenu && (
                <div className="absolute top-12 right-0 z-40 w-72 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl">
                  <div className="flex items-center justify-between gap-2 pb-3">
                    <div className="min-w-0">
                      <p className="truncate text-base font-bold text-slate-900">{displayName}</p>
                      <p className="truncate text-xs text-slate-500">
                        {user.email || studentPhone}
                      </p>
                    </div>
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-600">
                      <UserRound size={20} />
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pb-3">
                    <button
                      type="button"
                      className="flex flex-col items-center gap-1 rounded-xl bg-slate-100 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-200"
                      onClick={() => {
                        setShowProfileMenu(false);
                        setView("ride");
                      }}
                    >
                      <HelpCircle size={16} />
                      Help
                    </button>
                    <button
                      type="button"
                      className="flex flex-col items-center gap-1 rounded-xl bg-slate-100 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-200"
                      onClick={() => {
                        setShowProfileMenu(false);
                        setShowDeposit(true);
                      }}
                    >
                      <Wallet size={16} />
                      Wallet
                    </button>
                    <button
                      type="button"
                      className="flex flex-col items-center gap-1 rounded-xl bg-slate-100 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-200"
                      onClick={() => {
                        setShowProfileMenu(false);
                        setView("activity");
                      }}
                    >
                      <LayoutList size={16} />
                      Activity
                    </button>
                  </div>

                  <button
                    type="button"
                    className="flex w-full items-center justify-between border-y border-slate-100 py-3 text-left text-sm hover:bg-slate-50"
                    onClick={() => {
                      setShowProfileMenu(false);
                      setShowDeposit(true);
                    }}
                  >
                    <span className="text-slate-700">ShuttleX Cash</span>
                    <strong className="font-bold text-slate-900">{money(walletKobo)}</strong>
                  </button>

                  <div className="mt-2 space-y-1">
                    <button
                      type="button"
                      className="w-full rounded-lg px-2 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      onClick={() => {
                        setShowProfileMenu(false);
                        setView("activity");
                      }}
                    >
                      Manage account & rides
                    </button>
                    <button
                      type="button"
                      className="w-full rounded-lg bg-slate-50 py-2 text-center text-xs font-bold text-red-600 hover:bg-red-50"
                      onClick={() => void supabase.auth.signOut()}
                    >
                      Sign out
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <Button size="sm" className="rounded-full bg-slate-900 text-white" onClick={() => setShowSignIn(true)}>
              Sign in
            </Button>
          )}
        </div>
      </header>

      {pickingMode && (
        <div className="fixed top-16 left-1/2 z-30 -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-lg">
          Tap anywhere on the map to set {pickingMode}{" "}
          <button type="button" className="ml-2 underline" onClick={() => setPickingMode(null)}>
            Cancel
          </button>
        </div>
      )}

      {user && view === "activity" ? (
        <main className="mx-auto max-w-3xl space-y-4 px-4 py-6 sm:px-8">
          <div className="flex items-center justify-between">
            <h1 className="text-2xl font-bold text-slate-900">Activity & Wallet</h1>
            <Button variant="outline" size="sm" onClick={() => setView("ride")}>
              <Bike size={15} /> Back to Ride
            </Button>
          </div>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase text-slate-500">ShuttleX Cash</p>
                <p className="mt-0.5 text-3xl font-extrabold text-slate-900">{money(walletKobo)}</p>
              </div>
              <Button className="bg-slate-900 text-white hover:bg-slate-800" onClick={() => setShowDeposit(true)}>
                <Wallet size={15} /> Deposit Funds
              </Button>
            </div>
            {walletTransactions.length > 0 && (
              <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                <p className="text-xs font-semibold uppercase text-slate-500">Recent Wallet Activity</p>
                {walletTransactions.slice(0, 6).map((tx) => (
                  <div key={tx.id} className="flex items-center justify-between text-xs">
                    <span className="truncate pr-2 text-slate-600">{tx.label}</span>
                    <span
                      className={
                        tx.type === "ride_payment"
                          ? "shrink-0 font-semibold text-slate-800"
                          : "shrink-0 font-semibold text-primary"
                      }
                    >
                      {tx.type === "ride_payment" ? "-" : "+"}
                      {money(tx.amount_kobo)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] font-semibold uppercase text-slate-500">Total Rides</p>
              <p className="mt-1 text-xl font-extrabold">{totalRidesCount}</p>
            </div>
            <div className="rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] font-semibold uppercase text-slate-500">Completed</p>
              <p className="mt-1 text-xl font-extrabold text-primary">{completedRides.length}</p>
            </div>
            <div className="rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] font-semibold uppercase text-slate-500">Total Spent</p>
              <p className="mt-1 text-xl font-extrabold">{money(totalSpentKobo)}</p>
            </div>
            <div className="rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] font-semibold uppercase text-slate-500">Riders Online</p>
              <p className="mt-1 text-xl font-extrabold text-primary">{onlineRidersCount}</p>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 p-5">
            <h2 className="text-base font-bold text-slate-900">Past Rides</h2>
            {history.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">
                No past rides yet. Order your first campus ride!
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {history.map((item) => {
                  const needsPayment =
                    !["CANCELLED", "EXPIRED"].includes(item.status) &&
                    item.payment_status !== "PAID" &&
                    item.payment_status !== "REFUNDED";
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs"
                    >
                      <div className="min-w-0 pr-2">
                        <p className="truncate font-semibold text-slate-900">
                          {item.pickup} → {item.destination}
                        </p>
                        <p className="mt-0.5 capitalize text-slate-500">
                          {label(item.status)} · {new Date(item.created_at).toLocaleDateString()}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {needsPayment && (
                          <Button
                            size="sm"
                            disabled={busy}
                            onClick={() => void handlePayPending(item.id, item.fare_kobo)}
                          >
                            Pay
                          </Button>
                        )}
                        <span className="font-bold text-slate-900">{money(item.fare_kobo)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </main>
      ) : (
        /* Uber-style 3-Column Ride Layout */
        <main className="mx-auto grid max-w-[1400px] grid-cols-1 gap-6 px-4 py-5 sm:px-8 lg:grid-cols-[310px_1fr_430px] xl:grid-cols-[320px_1fr_520px]">
          {/* Left Column: "Get a ride" card */}
          <section className="self-start rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h1 className="mb-3 text-lg font-bold text-slate-900">Get a ride</h1>

            <div className="space-y-2.5">
              <div>
                <div className="mb-1 flex items-center justify-between text-[11px] text-slate-500">
                  <span className="font-semibold">Pickup location</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                      onClick={useCurrentGpsForPickup}
                      disabled={locating || !!activeRide}
                    >
                      <LocateFixed size={11} />
                      {locating ? "Locating..." : "GPS"}
                    </button>
                    <button
                      type="button"
                      className="font-semibold text-slate-600 hover:underline"
                      onClick={() => setPickingMode("pickup")}
                      disabled={!!activeRide}
                    >
                      Tap map
                    </button>
                    {CAMPUS_LANDMARKS.find((l) => l.name === pickup?.label) && (
                      <button
                        type="button"
                        className="font-semibold text-primary hover:underline"
                        onClick={() =>
                          setInspectedSpot(
                            CAMPUS_LANDMARKS.find((l) => l.name === pickup?.label) ?? null,
                          )
                        }
                      >
                        Photo/Video
                      </button>
                    )}
                  </div>
                </div>
                <div className="relative flex items-center rounded-lg bg-slate-100 px-3">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-slate-900" />
                  <select
                    aria-label="Pickup location"
                    disabled={!!activeRide}
                    className="w-full bg-transparent py-2.5 pl-2.5 text-xs font-medium text-slate-900 focus:outline-none"
                    value={
                      CAMPUS_LANDMARKS.find((l) => l.name === pickup?.label)?.id ?? "custom-pickup"
                    }
                    onChange={(e) => {
                      const found = CAMPUS_LANDMARKS.find((l) => l.id === e.target.value);
                      if (found) {
                        setPickup({
                          label: found.name,
                          latitude: found.latitude,
                          longitude: found.longitude,
                        });
                      }
                    }}
                  >
                    {!CAMPUS_LANDMARKS.some((l) => l.name === pickup?.label) && pickup && (
                      <option value="custom-pickup">{pickup.label}</option>
                    )}
                    {CAMPUS_LANDMARKS.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-[11px] text-slate-500">
                  <span className="font-semibold">Dropoff location</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="font-semibold text-primary hover:underline"
                      onClick={() => {
                        setSearchField((f) => (f === "destination" ? null : "destination"));
                        setPlaceQuery("");
                        setPlaceResults([]);
                      }}
                      disabled={!!activeRide}
                    >
                      Search
                    </button>
                    <button
                      type="button"
                      className="font-semibold text-slate-600 hover:underline"
                      onClick={() => setPickingMode("destination")}
                      disabled={!!activeRide}
                    >
                      Tap map
                    </button>
                  </div>
                </div>
                <div className="relative flex items-center rounded-lg bg-slate-100 px-3">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-[2px] bg-slate-900" />
                  <select
                    aria-label="Destination location"
                    disabled={!!activeRide}
                    className="w-full bg-transparent py-2.5 pl-2.5 text-xs font-medium text-slate-900 focus:outline-none"
                    value={
                      CAMPUS_LANDMARKS.find((l) => l.name === destination?.label)?.id ??
                      "custom-dest"
                    }
                    onChange={(e) => {
                      const found = CAMPUS_LANDMARKS.find((l) => l.id === e.target.value);
                      if (found) {
                        setDestination({
                          label: found.name,
                          latitude: found.latitude,
                          longitude: found.longitude,
                        });
                      }
                    }}
                  >
                    {!CAMPUS_LANDMARKS.some((l) => l.name === destination?.label) && destination && (
                      <option value="custom-dest">{destination.label}</option>
                    )}
                    {CAMPUS_LANDMARKS.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {searchField && user && !activeRide && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                  <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-slate-600">
                    <span>Search {searchField === "pickup" ? "pickup" : "dropoff"} address</span>
                    <button
                      type="button"
                      className="text-slate-400 hover:text-slate-700"
                      onClick={() => {
                        setSearchField(null);
                        setPlaceResults([]);
                      }}
                    >
                      Close
                    </button>
                  </div>
                  <Input
                    placeholder="Type street, hostel, or landmark..."
                    value={placeQuery}
                    onChange={(e) => void handlePlaceSearch(e.target.value)}
                    className="h-8 bg-white text-xs"
                  />
                  {placeResults.length > 0 && (
                    <div className="mt-1.5 max-h-40 space-y-1 overflow-y-auto">
                      {placeResults.map((item, idx) => (
                        <button
                          key={`${item.latitude}-${item.longitude}-${idx}`}
                          type="button"
                          className="w-full rounded-lg bg-white px-2.5 py-1.5 text-left text-xs hover:bg-slate-100"
                          onClick={() => {
                            const sel = {
                              label: item.label,
                              latitude: item.latitude,
                              longitude: item.longitude,
                            };
                            if (searchField === "pickup") setPickup(sel);
                            else setDestination(sel);
                            setSearchField(null);
                            setPlaceResults([]);
                            setPlaceQuery("");
                          }}
                        >
                          <p className="truncate font-semibold text-slate-900">{item.label}</p>
                          {item.subtitle && (
                            <p className="truncate text-[10px] text-slate-500">{item.subtitle}</p>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-2 text-xs font-medium text-slate-700">
                <Clock size={14} className="text-slate-900" />
                Pickup now
              </div>

              {!activeRide && (
                <div className="pt-1">
                  <p className="mb-1.5 text-[11px] font-semibold text-slate-500">
                    Popular campus dropoffs
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {CAMPUS_LANDMARKS.slice(0, 5).map((lm) => {
                      const active = destination?.label === lm.name;
                      return (
                        <button
                          key={lm.id}
                          type="button"
                          onClick={() =>
                            setDestination({
                              label: lm.name,
                              latitude: lm.latitude,
                              longitude: lm.longitude,
                            })
                          }
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                            active
                              ? "border-slate-900 bg-slate-900 text-white"
                              : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          {lm.name.replace("UNIOSUN ", "").replace(" Building", "")}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {user && !activeRide && (
                <div className="grid grid-cols-1 gap-2 pt-1">
                  <Input
                    placeholder="Your full name"
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    className="h-9 bg-slate-50 text-xs"
                  />
                  <Input
                    placeholder="Phone (e.g. 08012345678)"
                    value={studentPhone}
                    onChange={(e) => setStudentPhone(e.target.value)}
                    className="h-9 bg-slate-50 text-xs"
                  />
                </div>
              )}
            </div>
          </section>

          {/* Center Column: "Choose a ride" / Active Ride + Sticky Bottom Payment Bar */}
          <section className="flex min-h-[420px] flex-col justify-between lg:h-[calc(100vh-110px)]">
            <div className="space-y-4 overflow-y-auto pr-1">
              <h2 className="text-2xl font-bold text-slate-900">
                {activeRide ? "Your trip" : "Choose a ride"}
              </h2>

              {authLoading ? (
                <div className="flex items-center gap-2 py-8 text-sm text-slate-500">
                  <LoaderCircle className="animate-spin" size={18} />
                  Loading ShuttleX Student...
                </div>
              ) : !user ? (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center">
                  <p className="text-sm font-semibold text-slate-900">
                    Sign in to request a campus bike ride
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Choose your payment method, ping nearby riders, and track your rider live on the
                    map.
                  </p>
                  <Button
                    className="mt-4 bg-slate-900 text-white hover:bg-slate-800"
                    onClick={() => setShowSignIn(true)}
                  >
                    Sign in to continue
                  </Button>
                </div>
              ) : activeRide ? (
                <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-bold capitalize text-primary">
                      {["REQUESTED", "OFFERED"].includes(activeRide.status) && (
                        <LoaderCircle className="animate-spin" size={13} />
                      )}
                      {label(activeRide.status)}
                    </span>
                    <span className="text-lg font-extrabold text-slate-900">
                      {money(activeRide.fare_kobo)}
                    </span>
                  </div>

                  <p className="text-xs text-slate-600">
                    <strong>{activeRide.pickup}</strong> → <strong>{activeRide.destination}</strong>
                  </p>

                  {["REQUESTED", "OFFERED"].includes(activeRide.status) && (
                    <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-xs">
                      <p className="font-semibold text-slate-900">
                        {(stateQuery.data?.pendingOffersCount ?? 0) > 0
                          ? `Pinging ${stateQuery.data?.pendingOffersCount} online rider${stateQuery.data?.pendingOffersCount === 1 ? "" : "s"}...`
                          : "Searching for available riders nearby..."}
                      </p>
                      <div className="flex gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          className="flex-1"
                          disabled={busy}
                          onClick={() => void handleReping()}
                        >
                          <RefreshCw size={13} /> Ping Again
                        </Button>
                        <Button
                          variant="destructive"
                          size="sm"
                          className="flex-1"
                          disabled={busy}
                          onClick={() => void handleCancel()}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}

                  {rider && (
                    <div className="flex items-center justify-between rounded-xl border border-slate-200 p-3">
                      <div>
                        <p className="text-[11px] uppercase text-slate-500">Your Rider</p>
                        <p className="font-bold text-slate-900">
                          {rider.full_name || "ShuttleX Rider"}
                        </p>
                        <p className="text-xs text-slate-500">
                          {[rider.vehicle_type, rider.vehicle_details].filter(Boolean).join(" · ") ||
                            "Campus Bike"}
                        </p>
                        {riderDistanceMeters !== null && (
                          <p className="mt-0.5 text-xs font-semibold text-primary">
                            Live GPS ·{" "}
                            {riderDistanceMeters < 1000
                              ? `${riderDistanceMeters} m`
                              : `${(riderDistanceMeters / 1000).toFixed(1)} km`}{" "}
                            {activeRide.status === "IN_PROGRESS" ? "to destination" : "away"}
                          </p>
                        )}
                      </div>
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-900 text-white">
                        <Bike size={18} />
                      </div>
                    </div>
                  )}

                  {savedPin &&
                    ["ACCEPTED", "ARRIVING_AT_PICKUP", "ARRIVED_AT_PICKUP"].includes(
                      activeRide.status,
                    ) && (
                      <div className="rounded-xl border border-primary/30 bg-primary/5 p-3 text-center">
                        <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-primary">
                          <KeyRound size={14} /> Trip Start PIN
                        </div>
                        <p className="mt-1 font-mono text-2xl font-extrabold tracking-[0.3em]">
                          {savedPin}
                        </p>
                        <p className="mt-1 text-[11px] text-slate-500">
                          {activeRide.pin_verified
                            ? "PIN verified! Rider is ready to start."
                            : "Share this 4-digit PIN with your rider at pickup."}
                        </p>
                      </div>
                    )}

                  {activeRide.status === "IN_PROGRESS" && (
                    <div className="space-y-2 rounded-xl bg-primary/10 p-3 text-xs font-semibold text-primary">
                      <div className="flex items-center gap-2">
                        <ShieldCheck size={16} />
                        Trip in progress — heading to {activeRide.destination}.
                      </div>
                      {activeRide.payment_status === "AWAITING_PAYMENT" && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="w-full bg-white text-slate-900"
                          disabled={busy}
                          onClick={() => void handleConfirmCash(activeRide.id, activeRide.fare_kobo)}
                        >
                          <Banknote size={14} />
                          Confirm Cash Paid · {money(activeRide.fare_kobo)}
                        </Button>
                      )}
                    </div>
                  )}

                  {activeRide.status === "COMPLETED_PENDING_PAYMENT" && (
                    <div className="space-y-2 rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs">
                      <div className="flex items-center gap-1.5 font-bold text-primary">
                        <CheckCircle2 size={15} /> Arrived at destination!
                      </div>
                      <p className="text-slate-600">
                        Fare: <strong>{money(activeRide.fare_kobo)}</strong> · Payment:{" "}
                        <span className="capitalize">{label(activeRide.payment_status)}</span>
                      </p>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        {activeRide.payment_status !== "PAID" && (
                          <Button
                            variant="outline"
                            className="flex-1 bg-white text-slate-900"
                            size="sm"
                            disabled={busy}
                            onClick={() => void handleConfirmCash(activeRide.id, activeRide.fare_kobo)}
                          >
                            <Banknote size={14} />
                            Confirm Cash Paid
                          </Button>
                        )}
                        <Button
                          className="flex-1 bg-slate-900 text-white hover:bg-slate-800"
                          size="sm"
                          disabled={busy}
                          onClick={() => void handlePayPending(activeRide.id, activeRide.fare_kobo)}
                        >
                          {busy ? (
                            <LoaderCircle className="animate-spin" size={14} />
                          ) : (
                            <Wallet size={14} />
                          )}
                          {activeRide.payment_status === "PAID"
                            ? "Confirm & Credit Rider"
                            : `Pay with Wallet · ${money(activeRide.fare_kobo)}`}
                        </Button>
                      </div>
                    </div>
                  )}

                  {["ACCEPTED", "ARRIVING_AT_PICKUP"].includes(activeRide.status) && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full"
                      disabled={busy}
                      onClick={() => void handleCancel()}
                    >
                      Cancel Ride
                    </Button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Ride Option Card (Uber style) */}
                  <div className="flex items-center justify-between rounded-xl border-2 border-slate-900 bg-white p-4 shadow-sm">
                    <div className="flex items-center gap-3">
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-900">
                        <Bike size={24} />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900">ShuttleX Bike</span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                            {onlineRidersCount} online
                          </span>
                        </div>
                        <p className="text-xs text-slate-500">
                          {(displayDistance / 1000).toFixed(1)} km · ~{Math.ceil(displayDuration / 60)}{" "}
                          min trip
                        </p>
                      </div>
                    </div>
                    <span className="text-base font-extrabold text-slate-900">
                      {money(displayFare)}
                    </span>
                  </div>

                  {onlineRidersCount === 0 && (
                    <div className="flex flex-col items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-center">
                      <AlertTriangle className="text-amber-500" size={24} />
                      <p className="text-xs font-medium text-slate-700">
                        No riders are currently online at this pickup location. You can still
                        request and wait for a rider to come online.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {info && <p className="text-xs font-medium text-primary">{info}</p>}
              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}
            </div>

            {/* Uber-style Sticky Bottom Payment Selector + Request Button */}
            {user && !activeRide && (
              <div className="mt-4 flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-lg sm:flex-row sm:items-center">
                <div className="flex flex-1 items-center gap-2 rounded-lg px-2 py-1 hover:bg-slate-50">
                  {paymentMethod === "wallet" ? (
                    <Wallet size={16} className="shrink-0 text-primary" />
                  ) : (
                    <Banknote size={16} className="shrink-0 text-slate-700" />
                  )}
                  <select
                    aria-label="Choose payment method"
                    className="w-full bg-transparent text-xs font-semibold text-slate-900 focus:outline-none"
                    value={paymentMethod}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "deposit") {
                        setShowDeposit(true);
                      } else {
                        setPaymentMethod(val as "wallet" | "cash");
                      }
                    }}
                  >
                    <option value="wallet">ShuttleX Wallet ({money(walletKobo)})</option>
                    <option value="cash">Cash on Arrival</option>
                    <option value="deposit">+ Deposit to Wallet</option>
                  </select>
                </div>

                {hasEnoughBalance ? (
                  <Button
                    className="h-11 rounded-xl bg-slate-900 px-6 text-xs font-bold text-white hover:bg-slate-800 sm:w-auto"
                    disabled={busy}
                    onClick={() => void handleOrderRide()}
                  >
                    {busy ? <LoaderCircle className="animate-spin" size={15} /> : null}
                    {paymentMethod === "wallet"
                      ? `Pay & Request · ${money(displayFare)}`
                      : `Request Bike · ${money(displayFare)}`}
                  </Button>
                ) : (
                  <Button
                    className="h-11 rounded-xl bg-slate-900 px-6 text-xs font-bold text-white hover:bg-slate-800 sm:w-auto"
                    onClick={() => setShowDeposit(true)}
                  >
                    Deposit {money(displayFare - walletKobo)}
                  </Button>
                )}
              </div>
            )}
          </section>

          {/* Right Column: Uber-style Map */}
          <section className="h-[380px] lg:h-[calc(100vh-110px)]">
            <StudentMap
              pickup={mapPickup}
              pickupLabel={activeRide ? activeRide.pickup : pickup?.label}
              destination={mapDestination}
              destinationLabel={activeRide ? activeRide.destination : destination?.label}
              riderLocation={riderLocation}
              encodedPolyline={routeQuery.data?.encodedPolyline ?? null}
              onMapPick={pickingMode ? handleMapPick : undefined}
              onRecenterGps={activeRide ? undefined : useCurrentGpsForPickup}
              onSelectLandmark={(lm) => setInspectedSpot(lm)}
            />
          </section>
        </main>
      )}

      {showDeposit && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Deposit to student wallet"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-bold">Deposit to ShuttleX Cash</h2>
              <Button variant="ghost" size="icon" onClick={() => setShowDeposit(false)}>
                <X size={18} />
              </Button>
            </div>
            <p className="mb-3 text-xs text-slate-500">
              Current balance: <strong className="text-slate-900">{money(walletKobo)}</strong>.
            </p>
            <div className="mb-3 grid grid-cols-4 gap-2">
              {["500", "1000", "2000", "5000"].map((preset) => (
                <Button
                  key={preset}
                  type="button"
                  size="sm"
                  variant={depositAmount === preset ? "default" : "outline"}
                  onClick={() => setDepositAmount(preset)}
                >
                  ₦{Number(preset).toLocaleString()}
                </Button>
              ))}
            </div>
            <Input
              type="number"
              min={100}
              max={50000}
              placeholder="Amount in Naira (₦)"
              value={depositAmount}
              onChange={(e) => setDepositAmount(e.target.value)}
              className="mb-3"
            />
            {error && (
              <p className="form-error mb-3" role="alert">
                {error}
              </p>
            )}
            <div className="space-y-2">
              {flutterwaveConfigured ? (
                <Button
                  className="w-full bg-slate-900 text-white hover:bg-slate-800"
                  disabled={busy}
                  onClick={() => void handleDeposit(true)}
                >
                  {busy ? <LoaderCircle className="animate-spin" size={16} /> : <Wallet size={16} />}
                  Pay ₦{Number(depositAmount || 0).toLocaleString()} with Flutterwave
                </Button>
              ) : (
                <Button
                  className="w-full bg-slate-900 text-white hover:bg-slate-800"
                  disabled={busy}
                  onClick={() => void handleDeposit(false)}
                >
                  {busy ? <LoaderCircle className="animate-spin" size={16} /> : <Wallet size={16} />}
                  Deposit ₦{Number(depositAmount || 0).toLocaleString()}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {inspectedSpot && (
        <SpotReferenceModal
          spot={inspectedSpot}
          onClose={() => setInspectedSpot(null)}
          onSetPickup={
            activeRide
              ? undefined
              : () =>
                  setPickup({
                    label: inspectedSpot.name,
                    latitude: inspectedSpot.latitude,
                    longitude: inspectedSpot.longitude,
                  })
          }
          onSetDestination={
            activeRide
              ? undefined
              : () =>
                  setDestination({
                    label: inspectedSpot.name,
                    latitude: inspectedSpot.latitude,
                    longitude: inspectedSpot.longitude,
                  })
          }
        />
      )}

      {showSignIn && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Student authentication"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold">Student Sign In</h2>
              <Button variant="ghost" size="icon" onClick={() => setShowSignIn(false)}>
                <X size={18} />
              </Button>
            </div>
            <StudentAuth onDone={() => setShowSignIn(false)} />
          </div>
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { User } from "@supabase/supabase-js";
import {
  Bike,
  CheckCircle2,
  Clock,
  KeyRound,
  LayoutDashboard,
  LoaderCircle,
  LocateFixed,
  LogOut,
  MapPin,
  Navigation,
  RefreshCw,
  ShieldCheck,
  UserRound,
  Wallet,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import {
  CAMPUS_LANDMARKS,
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
  depositStudentWallet,
  estimateStudentRoute,
  getStudentState,
  payPendingRide,
  repingStudentRide,
  requestStudentRide,
} from "@/lib/student/student.functions";
import { StudentAuth } from "./auth";
import { StudentMap, type LatLng } from "./map";

interface PointSelection {
  label: string;
  latitude: number;
  longitude: number;
}

function pinStorageKey(rideId: string) {
  return `shuttlex-student-pin-${rideId}`;
}

export function StudentHome() {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [showSignIn, setShowSignIn] = useState(false);
  const [showDeposit, setShowDeposit] = useState(false);
  const [depositAmount, setDepositAmount] = useState("1000");
  const [view, setView] = useState<"ride" | "dashboard">("ride");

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

  const [studentName, setStudentName] = useState("");
  const [studentPhone, setStudentPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [savedPin, setSavedPin] = useState<string | null>(null);

  const fetchState = useServerFn(getStudentState);
  const depositWallet = useServerFn(depositStudentWallet);
  const estimateRoute = useServerFn(estimateStudentRoute);
  const requestRide = useServerFn(requestStudentRide);
  const repingRide = useServerFn(repingStudentRide);
  const cancelRide = useServerFn(cancelStudentRide);
  const payPending = useServerFn(payPendingRide);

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

  const routeQuery = useQuery({
    queryKey: [
      "student-route",
      pickup?.latitude,
      pickup?.longitude,
      destination?.latitude,
      destination?.longitude,
    ],
    queryFn: () => {
      if (!pickup || !destination) throw new Error("Select pickup and destination");
      return estimateRoute({
        data: {
          pickupLat: pickup.latitude,
          pickupLng: pickup.longitude,
          destinationLat: destination.latitude,
          destinationLng: destination.longitude,
        },
      });
    },
    enabled: !!user && !!pickup && !!destination && !activeRide,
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

  async function handleDeposit() {
    setError("");
    setInfo("");
    const parsed = Number(depositAmount);
    if (!Number.isFinite(parsed) || parsed < 100 || parsed > 50000) {
      setError("Enter a deposit amount between ₦100 and ₦50,000.");
      return;
    }
    setBusy(true);
    try {
      const res = await depositWallet({ data: { amountNaira: parsed } });
      setShowDeposit(false);
      setInfo(`Deposited ${money(parsed * 100)}. Wallet balance: ${money(res.walletKobo)}.`);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to complete deposit.");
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
      setInfo("Payment confirmed and rider credited!");
      await refresh();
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
  const targetLabel = activeRide?.status === "IN_PROGRESS" ? "D" : "P";
  const riderDistanceMeters =
    riderLocation && targetLocation
      ? haversineMeters(
          riderLocation.latitude,
          riderLocation.longitude,
          targetLocation.latitude,
          targetLocation.longitude,
        )
      : null;
  const mapFocus: LatLng | null =
    riderLocation ??
    (activeRide
      ? { latitude: activeRide.pickup_lat, longitude: activeRide.pickup_lng }
      : pickup);

  const walletKobo = stateQuery.data?.walletKobo ?? 0;
  const walletTransactions = stateQuery.data?.walletTransactions ?? [];
  const hasEnoughBalance = walletKobo >= displayFare;
  const completedRides = history.filter((r) =>
    ["COMPLETED", "PAYMENT_CONFIRMED", "COMPLETED_PENDING_PAYMENT"].includes(r.status),
  );
  const totalSpentKobo = completedRides.reduce((sum, r) => sum + (r.fare_kobo || 0), 0);
  const totalRidesCount = history.length + (activeRide ? 1 : 0);

  return (
    <div className="home-app">
      <StudentMap
        focusPoint={mapFocus}
        riderLocation={riderLocation}
        targetLocation={targetLocation}
        targetLabel={targetLabel}
        onMapPick={pickingMode ? handleMapPick : undefined}
      />

      <header className="home-top">
        <div className="flex items-center gap-2 rounded-full bg-white px-3 py-1.5 shadow-md">
          <Bike className="text-primary" size={18} />
          <span className="font-extrabold tracking-tight text-slate-900">
            shuttle<span className="text-primary">X</span>
          </span>
          <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold text-primary">
            STUDENT
          </span>
        </div>

        {user && (
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              className="rounded-full bg-white text-slate-900 shadow-md hover:bg-slate-100"
              onClick={() => setShowDeposit(true)}
            >
              <Wallet size={15} className="text-primary" />
              {money(walletKobo)}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="rounded-full bg-white text-slate-900 shadow-md hover:bg-slate-100"
              onClick={() => setView((v) => (v === "dashboard" ? "ride" : "dashboard"))}
            >
              {view === "dashboard" ? (
                <>
                  <Bike size={15} /> Book Ride
                </>
              ) : (
                <>
                  <LayoutDashboard size={15} /> Dashboard
                </>
              )}
            </Button>
            <Button
              variant="secondary"
              size="icon"
              className="map-button bg-white text-slate-900"
              aria-label="Sign out"
              onClick={() => void supabase.auth.signOut()}
            >
              <LogOut size={18} />
            </Button>
          </div>
        )}
      </header>

      {pickingMode && (
        <div className="fixed top-20 left-1/2 z-30 -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-lg">
          Tap anywhere on the map to set {pickingMode}{" "}
          <button type="button" className="ml-2 underline" onClick={() => setPickingMode(null)}>
            Cancel
          </button>
        </div>
      )}

      {user && view === "dashboard" ? (
        <main className="fixed inset-x-0 top-16 bottom-0 z-20 overflow-y-auto bg-slate-50/95 p-4">
          <div className="mx-auto max-w-2xl space-y-4 pb-8">
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <UserRound size={22} />
                  </div>
                  <div>
                    <h1 className="text-base font-bold text-slate-900">
                      {studentName ||
                        (typeof user.user_metadata?.["full_name"] === "string"
                          ? user.user_metadata["full_name"]
                          : "ShuttleX Student")}
                    </h1>
                    <p className="text-xs text-slate-500">
                      {user.email || studentPhone || "UNIOSUN Campus Rider"}
                    </p>
                  </div>
                </div>
                <Button size="sm" onClick={() => setView("ride")}>
                  <Bike size={15} /> Order Ride
                </Button>
              </div>
              {(studentPhone || user.phone) && (
                <p className="mt-2 text-xs text-slate-500">
                  Phone: <strong className="text-slate-700">{studentPhone || user.phone}</strong>
                </p>
              )}
            </section>

            <section className="rounded-2xl border border-primary/20 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase text-slate-500">
                    Student Wallet Balance
                  </p>
                  <p className="mt-0.5 text-2xl font-extrabold text-primary">
                    {money(walletKobo)}
                  </p>
                </div>
                <Button size="sm" onClick={() => setShowDeposit(true)}>
                  <Wallet size={15} /> Deposit Funds
                </Button>
              </div>
              {walletTransactions.length > 0 && (
                <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">
                    Recent Wallet Activity
                  </p>
                  {walletTransactions.slice(0, 5).map((tx) => (
                    <div key={tx.id} className="flex items-center justify-between text-xs">
                      <span className="truncate pr-2 text-slate-600">{tx.label}</span>
                      <span
                        className={
                          tx.type === "ride_payment"
                            ? "shrink-0 font-semibold text-slate-700"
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
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
                <p className="text-[11px] font-semibold uppercase text-slate-500">Total Rides</p>
                <p className="mt-1 text-xl font-extrabold text-slate-900">{totalRidesCount}</p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
                <p className="text-[11px] font-semibold uppercase text-slate-500">Completed</p>
                <p className="mt-1 text-xl font-extrabold text-primary">{completedRides.length}</p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
                <p className="text-[11px] font-semibold uppercase text-slate-500">Total Spent</p>
                <p className="mt-1 flex items-center gap-1 text-lg font-extrabold text-slate-900">
                  <Wallet size={15} className="text-primary" />
                  {money(totalSpentKobo)}
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
                <p className="text-[11px] font-semibold uppercase text-slate-500">Riders Online</p>
                <p className="mt-1 text-xl font-extrabold text-primary">
                  {stateQuery.data?.onlineRidersCount ?? 0}
                </p>
              </div>
            </section>

            {activeRide && (
              <section className="rounded-2xl border border-primary/30 bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-bold capitalize text-primary">
                      Active · {label(activeRide.status)}
                    </span>
                    <p className="mt-1.5 text-sm font-bold text-slate-900">
                      {activeRide.pickup} → {activeRide.destination}
                    </p>
                  </div>
                  <Button size="sm" onClick={() => setView("ride")}>
                    Track Live
                  </Button>
                </div>
              </section>
            )}

            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <h2 className="text-sm font-bold text-slate-900">Ride History</h2>
              {history.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  No past rides yet. Order your first campus ride from the map!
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
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs"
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
                          <span className="font-bold text-primary">{money(item.fare_kobo)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </main>
      ) : (
        <div className="fixed inset-x-0 bottom-0 z-20 mx-auto max-w-lg p-3 sm:p-4">
          <div className="max-h-[72vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-2xl">
            {authLoading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-slate-500">
                <LoaderCircle className="animate-spin" size={18} />
                Loading ShuttleX Student...
              </div>
            ) : !user ? (
              <div className="space-y-3 text-center">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <UserRound size={22} />
                </div>
                <h1 className="text-lg font-bold">Order a campus bike ride</h1>
                <p className="text-xs text-slate-500">
                  Sign in with your student email or phone to request rides around UNIOSUN and track
                  your rider live.
                </p>
                <Button className="w-full" onClick={() => setShowSignIn(true)}>
                  Sign in to order a ride
                </Button>
              </div>
            ) : activeRide ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-bold capitalize text-primary">
                    {["REQUESTED", "OFFERED"].includes(activeRide.status) && (
                      <LoaderCircle className="animate-spin" size={13} />
                    )}
                    {label(activeRide.status)}
                  </span>
                  <span className="text-base font-extrabold text-primary">
                    {money(activeRide.fare_kobo)}
                  </span>
                </div>

                <div className="rounded-xl bg-slate-100 p-3 text-xs">
                  <div className="flex items-start gap-2">
                    <MapPin className="mt-0.5 shrink-0 text-primary" size={14} />
                    <div>
                      <p className="text-[10px] font-semibold uppercase text-slate-500">Pickup</p>
                      <p className="font-semibold">{activeRide.pickup}</p>
                    </div>
                  </div>
                  <div className="mt-2 flex items-start gap-2">
                    <Navigation className="mt-0.5 shrink-0 text-slate-900" size={14} />
                    <div>
                      <p className="text-[10px] font-semibold uppercase text-slate-500">
                        Destination
                      </p>
                      <p className="font-semibold">{activeRide.destination}</p>
                    </div>
                  </div>
                </div>

                {["REQUESTED", "OFFERED"].includes(activeRide.status) && (
                  <div className="space-y-2 rounded-xl border border-primary/20 bg-primary/5 p-3 text-xs">
                    <p className="font-semibold text-slate-900">
                      {(stateQuery.data?.pendingOffersCount ?? 0) > 0
                        ? `Pinging ${stateQuery.data?.pendingOffersCount} online rider${stateQuery.data?.pendingOffersCount === 1 ? "" : "s"}...`
                        : "Searching for available riders nearby..."}
                    </p>
                    <p className="text-slate-600">
                      Riders receive an instant alarm ping. As soon as a rider accepts, their
                      details and your 4-digit trip PIN will appear here.
                    </p>
                    <div className="flex gap-2 pt-1">
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1"
                        disabled={busy}
                        onClick={() => void handleReping()}
                      >
                        <RefreshCw size={14} />
                        Ping Riders Again
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        className="flex-1"
                        disabled={busy}
                        onClick={() => void handleCancel()}
                      >
                        Cancel Ride
                      </Button>
                    </div>
                  </div>
                )}

                {rider && (
                  <div className="flex items-center justify-between rounded-xl border border-slate-200 p-3">
                    <div>
                      <p className="text-xs text-slate-500">Your Rider</p>
                      <p className="font-bold">{rider.full_name || "ShuttleX Rider"}</p>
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
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <Bike size={20} />
                    </div>
                  </div>
                )}

                {savedPin &&
                  ["ACCEPTED", "ARRIVING_AT_PICKUP", "ARRIVED_AT_PICKUP"].includes(
                    activeRide.status,
                  ) && (
                    <div className="rounded-xl border border-primary/30 bg-primary/5 p-3 text-center">
                      <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-primary">
                        <KeyRound size={14} />
                        Trip Start PIN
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
                  <div className="flex items-center gap-2 rounded-xl bg-primary/10 p-3 text-xs font-semibold text-primary">
                    <ShieldCheck size={16} />
                    Trip in progress — heading to {activeRide.destination}.
                  </div>
                )}

                {activeRide.status === "COMPLETED_PENDING_PAYMENT" && (
                  <div className="space-y-2 rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs">
                    <div className="flex items-center gap-1.5 font-bold text-primary">
                      <CheckCircle2 size={15} />
                      Arrived at destination!
                    </div>
                    <p className="text-slate-600">
                      Fare: <strong>{money(activeRide.fare_kobo)}</strong> · Payment status:{" "}
                      <span className="capitalize">{label(activeRide.payment_status)}</span>
                    </p>
                    <Button
                      className="primary-action w-full"
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void handlePayPending(activeRide.id, activeRide.fare_kobo)
                      }
                    >
                      {busy ? <LoaderCircle className="animate-spin" size={14} /> : <Wallet size={14} />}
                      {activeRide.payment_status === "PAID"
                        ? "Confirm & Credit Rider"
                        : `Pay Pending Ride · ${money(activeRide.fare_kobo)}`}
                    </Button>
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

                {info && <p className="text-xs font-medium text-primary">{info}</p>}
                {error && (
                  <p className="form-error" role="alert">
                    {error}
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h1 className="text-base font-bold">Where are you going?</h1>
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                    <Bike size={12} />
                    {stateQuery.data?.onlineRidersCount ?? 0} riders online
                  </span>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-500">Pickup</span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                        onClick={useCurrentGpsForPickup}
                        disabled={locating}
                      >
                        <LocateFixed size={12} />
                        {locating ? "Locating..." : "Use GPS"}
                      </button>
                      <button
                        type="button"
                        className="font-semibold text-slate-500 hover:underline"
                        onClick={() => setPickingMode("pickup")}
                      >
                        Tap map
                      </button>
                    </div>
                  </div>
                  <select
                    aria-label="Pickup location"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium"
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
                        {l.name} — {l.subtitle}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-500">Destination</span>
                    <button
                      type="button"
                      className="font-semibold text-slate-500 hover:underline"
                      onClick={() => setPickingMode("destination")}
                    >
                      Tap map
                    </button>
                  </div>
                  <select
                    aria-label="Destination location"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium"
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
                        {l.name} — {l.subtitle}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Input
                    placeholder="Your name"
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    className="h-9 text-xs"
                  />
                  <Input
                    placeholder="Phone (080...)"
                    value={studentPhone}
                    onChange={(e) => setStudentPhone(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>

                {pickup && destination && (
                  <div className="space-y-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-slate-600">
                        <Clock size={13} />
                        {(displayDistance / 1000).toFixed(1)} km · ~{Math.ceil(displayDuration / 60)}{" "}
                        min
                      </span>
                      <span className="text-sm font-extrabold text-primary">
                        {money(displayFare)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-200/80 pt-1.5">
                      <span className="text-slate-500">
                        Wallet: <strong className="text-slate-800">{money(walletKobo)}</strong>
                      </span>
                      <button
                        type="button"
                        className="font-semibold text-primary hover:underline"
                        onClick={() => setShowDeposit(true)}
                      >
                        + Deposit
                      </button>
                    </div>
                  </div>
                )}

                {!hasEnoughBalance && (
                  <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                    Deposit at least {money(displayFare - walletKobo)} to pay for this ride before
                    pinging riders.
                  </p>
                )}

                {info && <p className="text-xs font-medium text-primary">{info}</p>}
                {error && (
                  <p className="form-error" role="alert">
                    {error}
                  </p>
                )}

                {hasEnoughBalance ? (
                  <Button
                    className="primary-action w-full"
                    disabled={busy}
                    onClick={() => void handleOrderRide()}
                  >
                    {busy ? <LoaderCircle className="animate-spin" /> : <Bike />}
                    Pay & Order Ride · {money(displayFare)}
                  </Button>
                ) : (
                  <Button
                    className="primary-action w-full"
                    onClick={() => setShowDeposit(true)}
                  >
                    <Wallet size={16} />
                    Deposit {money(displayFare - walletKobo)} to Order
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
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
              <h2 className="text-base font-bold">Deposit to Wallet</h2>
              <Button variant="ghost" size="icon" onClick={() => setShowDeposit(false)}>
                <X size={18} />
              </Button>
            </div>
            <p className="mb-3 text-xs text-slate-500">
              Current balance: <strong className="text-slate-900">{money(walletKobo)}</strong>.
              Rides are paid upfront from your wallet before pinging riders.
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
            <Button className="w-full" disabled={busy} onClick={() => void handleDeposit()}>
              {busy ? <LoaderCircle className="animate-spin" size={16} /> : <Wallet size={16} />}
              Deposit ₦{Number(depositAmount || 0).toLocaleString()}
            </Button>
          </div>
        </div>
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

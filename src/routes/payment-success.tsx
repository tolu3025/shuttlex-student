import { useEffect, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AlertCircle, ArrowLeft, Bike, CheckCircle2, LoaderCircle, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { money, pageHead } from "@/lib/student/model";
import { verifyFlutterwaveDeposit } from "@/lib/student/student.functions";

export const Route = createFileRoute("/payment-success")({
  head: () =>
    pageHead("Payment Successful", "Your ShuttleX Student payment has been confirmed."),
  component: PaymentSuccessPage,
});

function PaymentSuccessPage() {
  const verifyFlw = useServerFn(verifyFlutterwaveDeposit);
  const [status, setStatus] = useState<"verifying" | "success" | "failed">("verifying");
  const [title, setTitle] = useState("Confirming payment...");
  const [subtitle, setSubtitle] = useState("Please wait while we verify your payment.");
  const [amountKobo, setAmountKobo] = useState<number | null>(null);
  const [walletKobo, setWalletKobo] = useState<number | null>(null);
  const [reference, setReference] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const flwStatus = params.get("status");
    const txRef = params.get("tx_ref");
    const transactionId = params.get("transaction_id");
    const kind = params.get("kind");
    const amountParam = params.get("amount_kobo");
    const labelParam = params.get("label");

    if (kind === "ride" || kind === "cash") {
      setStatus("success");
      setTitle("Payment Successful");
      setSubtitle(
        labelParam ||
          (kind === "cash"
            ? "Cash payment confirmed and rider credited."
            : "Your ride payment is confirmed and the rider has been credited."),
      );
      if (amountParam && Number.isFinite(Number(amountParam))) {
        setAmountKobo(Number(amountParam));
      }
      return;
    }

    if (!txRef || !transactionId) {
      setStatus("success");
      setTitle("Payment Successful");
      setSubtitle("Your payment has been processed.");
      return;
    }

    setReference(txRef);
    if (flwStatus && flwStatus !== "successful" && flwStatus !== "completed") {
      setStatus("failed");
      setTitle("Payment Not Completed");
      setSubtitle("Your Flutterwave transaction was cancelled or did not succeed.");
      return;
    }

    const runVerify = async () => {
      const { data: userRes } = await supabase.auth.getUser();
      if (cancelled) return;
      if (!userRes.user) {
        setStatus("failed");
        setTitle("Sign in required");
        setSubtitle("Sign in to your student account to complete payment verification.");
        return;
      }

      try {
        const res = await verifyFlw({ data: { transactionId, txRef } });
        if (cancelled) return;
        setStatus("success");
        setTitle("Payment Successful");
        setWalletKobo(res.walletKobo);
        if (amountParam && Number.isFinite(Number(amountParam))) {
          setAmountKobo(Number(amountParam));
        }
        setSubtitle(
          res.alreadyCredited
            ? "This deposit has already been credited to your ShuttleX wallet."
            : "Your ShuttleX wallet has been funded and is ready for rides.",
        );
      } catch (e) {
        if (cancelled) return;
        setStatus("failed");
        setTitle("Verification Failed");
        setSubtitle(
          e instanceof Error ? e.message : "Unable to verify your Flutterwave payment.",
        );
      }
    };

    void runVerify();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <header className="flex h-14 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-8">
        <Link to="/" className="text-xl font-extrabold tracking-tight text-slate-900">
          Shuttle<span className="text-primary">X</span>
        </Link>
        <Button variant="ghost" size="sm" asChild>
          <Link to="/">
            <ArrowLeft size={15} /> Back to Ride
          </Link>
        </Button>
      </header>

      <main className="flex flex-1 items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xl">
          {status === "verifying" ? (
            <div className="space-y-3 py-6">
              <LoaderCircle className="mx-auto animate-spin text-primary" size={42} />
              <h1 className="text-xl font-bold">{title}</h1>
              <p className="text-xs text-slate-500">{subtitle}</p>
            </div>
          ) : status === "failed" ? (
            <div className="space-y-4 py-2">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-100 text-red-600">
                <AlertCircle size={32} />
              </div>
              <h1 className="text-xl font-bold text-slate-900">{title}</h1>
              <p className="text-xs text-slate-500">{subtitle}</p>
              <Button className="w-full bg-slate-900 text-white hover:bg-slate-800" asChild>
                <Link to="/">Return to ShuttleX</Link>
              </Button>
            </div>
          ) : (
            <div className="space-y-4 py-2">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-primary/15 text-primary">
                <CheckCircle2 size={38} />
              </div>
              <div>
                <h1 className="text-2xl font-extrabold text-slate-900">{title}</h1>
                <p className="mt-1 text-xs text-slate-500">{subtitle}</p>
              </div>

              {(amountKobo !== null || walletKobo !== null || reference) && (
                <div className="space-y-2 rounded-xl border border-slate-100 bg-slate-50 p-4 text-left text-xs">
                  {amountKobo !== null && (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Amount</span>
                      <strong className="text-sm font-extrabold text-slate-900">
                        {money(amountKobo)}
                      </strong>
                    </div>
                  )}
                  {walletKobo !== null && (
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 text-slate-500">
                        <Wallet size={13} className="text-primary" /> Wallet Balance
                      </span>
                      <strong className="text-sm font-extrabold text-primary">
                        {money(walletKobo)}
                      </strong>
                    </div>
                  )}
                  {reference && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">Reference</span>
                      <span className="truncate font-mono text-[11px] text-slate-700">
                        {reference}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <Button className="w-full bg-slate-900 text-white hover:bg-slate-800" asChild>
                <Link to="/">
                  <Bike size={16} /> Order a Ride
                </Link>
              </Button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

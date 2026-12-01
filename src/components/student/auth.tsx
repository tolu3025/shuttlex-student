import { useState } from "react";
import { ArrowLeft, ArrowRight, LoaderCircle, Mail, Phone, ShieldCheck } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { normalizePhone, phoneSchema } from "@/lib/student/model";

const fullNameSchema = z.string().trim().min(2, "Enter your full name.");
const emailSchema = z.string().trim().email("Enter a valid email address.");
const passwordSchema = z.string().min(6, "Password must be at least 6 characters.");

export function StudentAuth({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<"email" | "phone">("email");
  const [signup, setSignup] = useState(false);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState("");
  const [error, setError] = useState("");

  async function submitEmail() {
    setError("");
    setInfo("");

    let validPhoneNumber = "";
    let validFullName = "";
    if (signup) {
      const nameCheck = fullNameSchema.safeParse(fullName);
      if (!nameCheck.success) {
        setError(nameCheck.error.issues[0]?.message ?? "Enter your full name.");
        return;
      }
      validFullName = nameCheck.data;

      const normalized = normalizePhone("+234", phone);
      const phoneCheck = phoneSchema.safeParse(normalized);
      if (!phoneCheck.success) {
        setError("Enter a valid phone number (e.g. 08012345678).");
        return;
      }
      validPhoneNumber = phoneCheck.data;
    }

    const validEmail = emailSchema.safeParse(email);
    if (!validEmail.success) {
      setError(validEmail.error.issues[0]?.message ?? "Enter a valid email address.");
      return;
    }
    const validPass = passwordSchema.safeParse(password);
    if (!validPass.success) {
      setError(validPass.error.issues[0]?.message ?? "Enter your password.");
      return;
    }

    setBusy(true);
    try {
      if (signup) {
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: validEmail.data,
          password: validPass.data,
          options: {
            data: {
              full_name: validFullName,
              phone: validPhoneNumber,
            },
          },
        });
        const alreadyExists =
          (signUpErr && /already registered|already exists/i.test(signUpErr.message)) ||
          (!signUpErr && data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0);

        if (alreadyExists) {
          const { error: fallbackSignInErr } = await supabase.auth.signInWithPassword({
            email: validEmail.data,
            password: validPass.data,
          });
          if (!fallbackSignInErr) {
            onDone();
            return;
          }
          setSignup(false);
          setError("This email is already registered. Enter your password to sign in.");
          return;
        }

        if (signUpErr) throw signUpErr;
        if (data.session) {
          onDone();
        } else {
          setInfo(
            "Account created. Click the confirmation link sent to your email, then sign in here.",
          );
          setSignup(false);
        }
      } else {
        const { error: signInErr } = await supabase.auth.signInWithPassword({
          email: validEmail.data,
          password: validPass.data,
        });
        if (signInErr) throw signInErr;
        onDone();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in service unavailable");
    } finally {
      setBusy(false);
    }
  }

  async function submitPhone() {
    setError("");
    setInfo("");
    const normalized = normalizePhone("+234", phone);
    const valid = phoneSchema.safeParse(normalized);
    if (!valid.success) {
      setError(valid.error.issues[0]?.message ?? "Invalid phone number");
      return;
    }
    if (sent && !/^\d{6}$/.test(otp)) {
      setError("Enter the six-digit code");
      return;
    }
    setBusy(true);
    try {
      if (!sent) {
        const { error: otpErr } = await supabase.auth.signInWithOtp({ phone: valid.data });
        if (otpErr) {
          if (/phone|sms|provider|disabled/i.test(otpErr.message)) {
            throw new Error(
              "Phone SMS sign-in is not enabled on the server yet. Use Email & password.",
            );
          }
          throw otpErr;
        }
        setSent(true);
      } else {
        const { error: verifyErr } = await supabase.auth.verifyOtp({
          phone: valid.data,
          token: otp,
          type: "sms",
        });
        if (verifyErr) throw verifyErr;
        onDone();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in service unavailable");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <Button
          type="button"
          variant={mode === "email" ? "default" : "outline"}
          size="sm"
          className="flex-1"
          onClick={() => {
            setMode("email");
            setError("");
            setInfo("");
          }}
        >
          <Mail size={14} /> Email
        </Button>
        <Button
          type="button"
          variant={mode === "phone" ? "default" : "outline"}
          size="sm"
          className="flex-1"
          onClick={() => {
            setMode("phone");
            setError("");
            setInfo("");
          }}
        >
          <Phone size={14} /> Phone
        </Button>
      </div>

      {mode === "email" ? (
        <form
          className="space-y-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            void submitEmail();
          }}
        >
          {signup && (
            <>
              <Input
                type="text"
                required
                placeholder="Full name *"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                autoComplete="name"
              />
              <Input
                type="tel"
                required
                placeholder="Phone number * (e.g. 08012345678)"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                autoComplete="tel"
              />
            </>
          )}
          <Input
            type="email"
            required
            placeholder="Email address *"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
          />
          <Input
            type="password"
            required
            minLength={6}
            placeholder="Password * (min 6 chars)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={signup ? "new-password" : "current-password"}
          />
          {info && <p className="text-xs font-medium text-primary">{info}</p>}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? <LoaderCircle className="animate-spin" size={16} /> : <ArrowRight size={16} />}
            {signup ? "Create student account" : "Sign in"}
          </Button>
          <button
            type="button"
            className="w-full text-center text-xs font-medium text-muted-foreground hover:underline"
            onClick={() => {
              setSignup((s) => !s);
              setError("");
              setInfo("");
            }}
          >
            {signup ? "Already have an account? Sign in" : "New to ShuttleX? Create account"}
          </button>
        </form>
      ) : (
        <form
          className="space-y-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            void submitPhone();
          }}
        >
          <Input
            type="tel"
            placeholder="Phone number (e.g. 08012345678)"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            disabled={sent}
          />
          {sent && (
            <Input
              type="text"
              inputMode="numeric"
              maxLength={6}
              placeholder="6-digit SMS code"
              value={otp}
              onChange={(e) => setOtp(e.target.value)}
            />
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? <LoaderCircle className="animate-spin" size={16} /> : <ShieldCheck size={16} />}
            {sent ? "Verify code" : "Send SMS code"}
          </Button>
          {sent && (
            <button
              type="button"
              className="inline-flex w-full items-center justify-center gap-1 text-xs text-muted-foreground hover:underline"
              onClick={() => {
                setSent(false);
                setOtp("");
              }}
            >
              <ArrowLeft size={12} /> Change phone number
            </button>
          )}
        </form>
      )}
    </div>
  );
}

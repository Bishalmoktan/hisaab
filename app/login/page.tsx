"use client";

import { createClient } from "@/lib/supabase/client";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ThemeMenuButton } from "@/components/theme/theme-selector";
import { Banknote, Users, TrendingUp, ShieldCheck, QrCode } from "lucide-react";

function LoginContent() {
  const searchParams = useSearchParams();
  const error = searchParams.get("error");
  const redirectTo = searchParams.get("redirect") || "/dashboard";

  const handleGoogleLogin = async () => {
    const supabase = createClient();
    try {
      await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${location.origin}/auth/callback?redirect=${encodeURIComponent(
            redirectTo,
          )}`,
        },
      });
    } catch (error) {}
  };

  return (
    <div className="relative min-h-screen bg-surface text-on-surface flex items-center justify-center p-4 sm:p-6">
      <div className="fixed top-4 right-4 z-30">
        <ThemeMenuButton compact persist={false} side="bottom" align="end" />
      </div>
      <div className="w-full max-w-5xl grid lg:grid-cols-12 gap-8 lg:gap-12 items-center">
        {/* Left: Editorial Value Proposition */}
        <div className="lg:col-span-7 space-y-7 hidden lg:block">
          <div className="inline-flex items-center gap-3">
            <span className="inline-flex items-center justify-center w-10 h-10 rounded-sm bg-primary text-on-primary">
              <Banknote className="w-5 h-5" />
            </span>
            <div>
              <span className="font-headline text-xl font-semibold text-on-surface tracking-[-0.2px]">
                Hisaab
              </span>
              <span className="block text-xs text-on-surface-variant">
                Shared Expense Ledger
              </span>
            </div>
          </div>

          <div className="space-y-3">
            <h1 className="font-headline text-4xl font-bold text-on-surface leading-[1.15] tracking-[-0.75px]">
              Split expenses <span className="text-primary">precisely</span>, settle without guesswork.
            </h1>
            <p className="text-base text-on-surface-variant max-w-xl leading-relaxed">
              Assign exact amounts per person, track real-time balances, verify repayments, and share your Bank QR so friends pay you back in seconds.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-3.5 pt-1">
            {[
              {
                icon: Users,
                title: "Group Ledgers",
                desc: "Housemates, trips, dining circles, and shared boards in one place.",
              },
              {
                icon: TrendingUp,
                title: "Live Balances",
                desc: "Instant net balances and itemized per-person breakdowns.",
              },
              {
                icon: QrCode,
                title: "Direct Bank QR",
                desc: "Attach your payment QR once and display it on every expense.",
              },
              {
                icon: ShieldCheck,
                title: "Verified Settlement",
                desc: "Confirm and approve payments before marking debts settled.",
              },
            ].map(({ icon: Icon, title, desc }) => (
              <div
                key={title}
                className="p-4 rounded bg-surface-container-lowest border border-outline-variant flex gap-3 items-start"
              >
                <div className="w-8 h-8 bg-primary-container text-on-primary-container rounded-sm flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-semibold text-on-surface text-sm">
                    {title}
                  </div>
                  <div className="text-on-surface-variant text-xs mt-0.5 leading-relaxed">
                    {desc}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right: Sign In Card */}
        <div className="lg:col-span-5 flex justify-center">
          <Card className="w-full max-w-sm border border-outline-variant bg-surface-container-lowest rounded shadow-none">
            <CardHeader className="pb-4 space-y-2">
              <div className="flex items-center gap-2.5 lg:hidden mb-2">
                <span className="inline-flex items-center justify-center w-9 h-9 rounded-sm bg-primary text-on-primary">
                  <Banknote className="w-4 h-4" />
                </span>
                <span className="font-headline text-lg font-semibold text-on-surface">
                  Hisaab
                </span>
              </div>
              <CardTitle className="font-headline text-2xl font-semibold text-on-surface tracking-[-0.4px]">
                Sign in to Hisaab
              </CardTitle>
              <CardDescription className="text-sm text-on-surface-variant">
                Use your Google account to access your groups and expenses.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {error && (
                <Alert variant="destructive" className="bg-error-container border-outline-variant text-on-error-container">
                  <AlertDescription className="text-xs sm:text-sm">
                    Authentication failed. Please try again.
                  </AlertDescription>
                </Alert>
              )}

              <Button
                onClick={handleGoogleLogin}
                className="w-full h-11 bg-surface-container-lowest border border-outline-variant text-on-surface hover:bg-surface-container-low hover:border-outline transition-colors duration-state-change ease-state-change gap-2.5 font-medium text-sm rounded-sm"
                variant="outline"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                  <path
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    fill="#4285F4"
                  />
                  <path
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    fill="#34A853"
                  />
                  <path
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    fill="#FBBC05"
                  />
                  <path
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    fill="#EA4335"
                  />
                </svg>
                Continue with Google
              </Button>

              <p className="text-center text-xs text-on-surface-variant leading-relaxed">
                By continuing, you agree to our terms of service and privacy policy.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginContent />
    </Suspense>
  );
}

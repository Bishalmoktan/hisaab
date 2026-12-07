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
import { Wallet, Users, TrendingUp, ShieldCheck, QrCode } from "lucide-react";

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
    <div className="min-h-screen bg-[#F7F8FA] relative flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-5xl grid lg:grid-cols-12 gap-8 lg:gap-12 items-center">
        {/* Left: Product Value Proposition */}
        <div className="lg:col-span-7 space-y-7 hidden lg:block">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center shadow-sm">
              <Wallet className="w-5 h-5 text-white" />
            </div>
            <div>
              <span className="text-xl font-bold text-slate-900 tracking-tight">
                Hisaab
              </span>
              <span className="block text-xs text-slate-500 font-medium">
                Fair Group Expense Ledger
              </span>
            </div>
          </div>

          <div className="space-y-3">
            <h1 className="text-4xl font-bold text-slate-900 leading-[1.15] tracking-tight">
              Split expenses <span className="text-blue-600">precisely</span>, settle without guesswork.
            </h1>
            <p className="text-base text-slate-600 max-w-xl leading-relaxed">
              Assign exact amounts per person, track real-time balances, verify repayments, and share your Bank QR so friends pay you back in seconds.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-3.5 pt-2">
            {[
              {
                icon: Users,
                title: "Group Ledgers",
                desc: "Roommates, trips, dinners, and shared boards in one place.",
              },
              {
                icon: TrendingUp,
                title: "Live Balances",
                desc: "Instant net balances and itemized per-person breakdowns.",
              },
              {
                icon: QrCode,
                title: "Direct Bank QR",
                desc: "Attach your payment QR once and show it on every expense.",
              },
              {
                icon: ShieldCheck,
                title: "Verified Settlement",
                desc: "Confirm and approve payments before marking debts settled.",
              },
            ].map(({ icon: Icon, title, desc }) => (
              <div
                key={title}
                className="p-4 rounded-xl bg-white border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex gap-3 items-start"
              >
                <div className="w-8 h-8 bg-blue-50 border border-blue-100 rounded-lg flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4 text-blue-600" />
                </div>
                <div>
                  <div className="font-semibold text-slate-900 text-sm">
                    {title}
                  </div>
                  <div className="text-slate-500 text-xs mt-0.5 leading-relaxed">
                    {desc}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right: Sign In Card */}
        <div className="lg:col-span-5 flex justify-center">
          <Card className="w-full max-w-sm border border-slate-200/90 shadow-lg bg-white rounded-2xl">
            <CardHeader className="pb-4 space-y-2">
              <div className="flex items-center gap-2.5 lg:hidden mb-2">
                <div className="w-9 h-9 bg-blue-600 rounded-xl flex items-center justify-center shadow-sm">
                  <Wallet className="w-4 h-4 text-white" />
                </div>
                <span className="text-lg font-bold text-slate-900 tracking-tight">
                  Hisaab
                </span>
              </div>
              <CardTitle className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                Sign in to Hisaab
              </CardTitle>
              <CardDescription className="text-xs sm:text-sm text-slate-500">
                Use your Google account to access your groups and expenses.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {error && (
                <Alert variant="destructive">
                  <AlertDescription className="text-xs sm:text-sm">
                    Authentication failed. Please try again.
                  </AlertDescription>
                </Alert>
              )}

              <Button
                onClick={handleGoogleLogin}
                className="w-full h-11 bg-white border border-slate-300 text-slate-800 hover:bg-slate-50 hover:border-slate-400 transition-all gap-2.5 font-semibold text-sm rounded-xl shadow-xs"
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

              <p className="text-center text-[11px] text-slate-400 leading-relaxed">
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

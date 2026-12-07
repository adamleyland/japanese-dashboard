"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { getSafeAuthUser } from "@/lib/auth";
import AuthGate from "@/components/auth/AuthGate";
import KotonohaApp from "@/components/v2/KotonohaApp";

export default function HomePage() {
  const [authUser, setAuthUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  useEffect(() => {
    let active = true;
    getSafeAuthUser().then((user) => {
      if (active) {
        setAuthUser(user);
        setAuthLoading(false);
      }
    });
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) {
        setAuthUser(session?.user || null);
        setAuthLoading(false);
      }
    });
    return () => {
      active = false;
      subscription?.subscription?.unsubscribe?.();
    };
  }, []);

  if (authLoading || !authUser) {
    return (
      <AuthGate
        authLoading={authLoading}
        user={authUser}
        isMobile
        isCompact
      />
    );
  }

  return <KotonohaApp />;
}

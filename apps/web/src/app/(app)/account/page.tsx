"use client";

import { useAuth } from "@/lib/auth-context";
import { AiConsentCard } from "@/components/ai-consent-card";
import { ChangePasswordForm } from "@/components/change-password-form";
import { DeviceList } from "@/components/device-list";
import { PageShell } from "@/components/page-shell";

export default function AccountPage() {
  const { user } = useAuth();

  return (
    <PageShell title="Account" description={user ? `${user.name}, ${user.email}` : undefined}>
      <AiConsentCard />
      <DeviceList />
      {user && <ChangePasswordForm email={user.email} />}
    </PageShell>
  );
}

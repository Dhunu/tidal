import { Suspense } from "react";
import { connection } from "next/server";
import { AuthCard, AuthForm } from "@/components/auth/auth-form";
import { cloudRepo } from "@/lib/cloud/repo";
import { inviteDetails } from "@/lib/cloud/service";

async function InviteContent({ params }: { params: Promise<{ token: string }> }) {
  await connection();
  const { token } = await params;
  const details = await inviteDetails(await cloudRepo(), token, new Date());

  if (details.status !== "ok") {
    const message = {
      invalid: "This invite link is not valid.",
      used: "This invite was already used.",
      expired: "This invite has expired. Ask for a new one.",
    }[details.status];
    return <AuthCard title="Invite"><p className="text-sm text-muted-foreground">{message}</p></AuthCard>;
  }

  const title = `Join ${details.orgName} as ${details.roleName}`;
  const fields = details.accountExists
    ? [{ name: "password", label: `Password for ${details.email}`, type: "password", autoComplete: "current-password" }]
    : [
        { name: "name", label: "Your name" },
        { name: "password", label: "Choose a password (at least 8 characters)", type: "password", autoComplete: "new-password" },
      ];
  return (
    <AuthCard title={title}>
      <AuthForm endpoint="/api/invites/accept" extra={{ token }} submitLabel="Accept invite" redirectTo="/" fields={fields} />
    </AuthCard>
  );
}

export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  return (
    <Suspense fallback={null}>
      <InviteContent params={params} />
    </Suspense>
  );
}

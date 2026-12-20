import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AdminShell } from "@/components/admin/admin-console";
import { currentUser } from "@/lib/cloud/session";

// The layout keeps the sidebar mounted across /admin pages: only the page on the right is replaced.
async function Guard({ children }: { children: ReactNode }) {
  await connection();
  const me = await currentUser();
  // Only the platform admin has this console. Everyone else goes to the normal board.
  if (!me?.superAdmin) redirect("/");
  return <AdminShell email={me.email ?? me.name}>{children}</AdminShell>;
}

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={null}>
      <Guard>{children}</Guard>
    </Suspense>
  );
}

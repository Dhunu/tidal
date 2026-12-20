import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { TrackerApp } from "@/components/tracker/tracker-app";
import { currentUser } from "@/lib/cloud/session";

// One shell for the board, its filtered views, tickets, team and profile. The sidebar stays mounted while the URL changes.
async function Guard({ children }: { children: ReactNode }) {
  await connection();
  const me = await currentUser();
  // The platform admin gets the admin console instead of the board.
  if (me?.superAdmin) redirect("/admin");
  return (
    <>
      <TrackerApp />
      {children}
    </>
  );
}

export default function TrackerLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={null}>
      <Guard>{children}</Guard>
    </Suspense>
  );
}

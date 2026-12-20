import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AdminPanel, type AdminView } from "@/components/admin/admin-console";

// Kept here, not imported: admin-console is a client module, so its exports are not plain arrays on the server.
const ADMIN_VIEWS: readonly AdminView[] = ["overview", "users", "organisations", "reports", "audit"];

type Params = { params: Promise<{ section?: string[] }> };

// The tab is part of the URL (/admin, /admin/users, /admin/organisations, /admin/audit), so a refresh keeps it.
// The sidebar and the access check live in the /admin layout; this page only picks the right-hand view.
export default function Admin(props: Params) {
  return (
    <Suspense fallback={null}>
      <AdminPage {...props} />
    </Suspense>
  );
}

async function AdminPage({ params }: Params) {
  const { section = [] } = await params;
  if (section.length > 1) notFound();
  const view = ADMIN_VIEWS.find((v) => v === (section[0] ?? "overview"));
  if (!view) notFound();
  return <AdminPanel view={view} />;
}

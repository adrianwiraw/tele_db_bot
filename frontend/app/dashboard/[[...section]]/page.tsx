import { headers } from "next/headers";
import { notFound } from "next/navigation";
import Dashboard, { type PageId } from "../../dashboard-client";

const pageBySlug: Record<string, PageId> = {
  limiter: "limiter",
  tarif: "tarif",
  "fitur-admin": "admin_tools",
  riwayat: "history",
};

export default async function DashboardPage({
  params,
}: {
  params: Promise<{ section?: string[] }>;
}) {
  const { section } = await params;
  if (section && section.length > 1) notFound();

  const slug = section?.[0];
  if (slug && !pageBySlug[slug]) notFound();

  const requestHeaders = await headers();
  const adminUsername = requestHeaders.get("x-admin-username") || "Admin";
  const initialPage = slug ? pageBySlug[slug] : "customers";

  return (
    <Dashboard
      initialAdminUsername={adminUsername}
      initialPage={initialPage}
    />
  );
}

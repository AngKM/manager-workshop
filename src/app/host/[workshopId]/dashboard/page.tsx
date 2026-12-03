import { Suspense } from "react";
import WorkshopDashboard from "./workshop-dashboard";

async function WorkshopDashboardPageContent({
  params,
}: {
  params: Promise<{ workshopId: string }>;
}) {
  const { workshopId } = await params;
  return <WorkshopDashboard workshopId={workshopId} />;
}

export default function WorkshopDashboardPage({
  params,
}: {
  params: Promise<{ workshopId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center px-6">
          <p className="text-sm text-muted">Loading analysis dashboard...</p>
        </main>
      }
    >
      <WorkshopDashboardPageContent params={params} />
    </Suspense>
  );
}

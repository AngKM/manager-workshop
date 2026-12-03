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
        <main className="mx-auto flex min-h-screen w-full max-w-5xl items-center px-6 py-12">
          <p>Loading analysis dashboard...</p>
        </main>
      }
    >
      <WorkshopDashboardPageContent params={params} />
    </Suspense>
  );
}

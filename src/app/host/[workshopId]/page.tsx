import { Suspense } from "react";
import WorkshopEditor from "./workshop-editor";

async function WorkshopPageContent({
  params,
}: {
  params: Promise<{ workshopId: string }>;
}) {
  const { workshopId } = await params;
  return <WorkshopEditor workshopId={workshopId} />;
}

export default function WorkshopPage({
  params,
}: {
  params: Promise<{ workshopId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center px-6">
          <p className="text-sm text-muted">Loading workshop...</p>
        </main>
      }
    >
      <WorkshopPageContent params={params} />
    </Suspense>
  );
}

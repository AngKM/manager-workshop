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
        <main className="mx-auto flex min-h-screen w-full max-w-4xl items-center px-6 py-12">
          <p>Loading workshop...</p>
        </main>
      }
    >
      <WorkshopPageContent params={params} />
    </Suspense>
  );
}

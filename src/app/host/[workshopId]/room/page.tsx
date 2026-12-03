import { Suspense } from "react";
import HostRoom from "./host-room";

async function HostRoomPageContent({
  params,
}: {
  params: Promise<{ workshopId: string }>;
}) {
  const { workshopId } = await params;
  return <HostRoom workshopId={workshopId} />;
}

export default function HostRoomPage({
  params,
}: {
  params: Promise<{ workshopId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center px-6">
          <p className="text-sm text-muted">Loading participant room...</p>
        </main>
      }
    >
      <HostRoomPageContent params={params} />
    </Suspense>
  );
}

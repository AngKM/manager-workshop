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
        <main className="mx-auto flex min-h-screen w-full max-w-4xl items-center px-6 py-12">
          <p>Loading participant room...</p>
        </main>
      }
    >
      <HostRoomPageContent params={params} />
    </Suspense>
  );
}

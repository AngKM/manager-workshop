import { Suspense } from "react";
import ParticipantRoom from "./participant-room";

async function ParticipantRoomPageContent({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  return <ParticipantRoom roomCode={code} />;
}

export default function ParticipantRoomPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center px-6">
          <p className="text-sm text-muted">Loading room...</p>
        </main>
      }
    >
      <ParticipantRoomPageContent params={params} />
    </Suspense>
  );
}

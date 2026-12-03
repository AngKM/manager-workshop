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
        <main className="mx-auto flex min-h-screen w-full max-w-2xl items-center px-5 py-10">
          <p>Loading room...</p>
        </main>
      }
    >
      <ParticipantRoomPageContent params={params} />
    </Suspense>
  );
}

import { Suspense } from "react";
import JoinRoomForm from "./join-room-form";

export default function JoinRoomPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center px-6">
          <p className="text-sm text-muted">Loading join form...</p>
        </main>
      }
    >
      <JoinRoomForm />
    </Suspense>
  );
}

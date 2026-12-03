import { Suspense } from "react";
import JoinRoomForm from "./join-room-form";

export default function JoinRoomPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto flex min-h-screen w-full max-w-md items-center px-5 py-10">
          <p>Loading join form...</p>
        </main>
      }
    >
      <JoinRoomForm />
    </Suspense>
  );
}

export const metadata = { title: "Offline · Tidal" };

export default function OfflinePage() {
  return (
    <main className="grid h-full place-items-center p-8 text-center">
      <div className="max-w-sm">
        <h1 className="text-lg font-medium">You&apos;re offline</h1>
        <p className="mt-2 text-muted-foreground">
          Tidal needs a connection to load and save tickets. Reconnect, then reload this page.
        </p>
      </div>
    </main>
  );
}

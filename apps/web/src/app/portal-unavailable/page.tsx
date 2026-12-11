// Shown by middleware.ts when the portal can't say who this is. HomeNews stays
// closed until it can: an unanswered check is never a yes.
export default function PortalUnavailablePage() {
  return (
    <main className="mx-auto max-w-5xl px-6 py-16 text-center">
      <h2 className="text-xl font-semibold mb-2">Sign-in isn't answering</h2>
      <p className="text-muted-foreground mb-6">
        HomeNews can't check who you are right now. Try again in a minute.
      </p>
      <a href="/" className="text-sm underline text-muted-foreground hover:text-foreground">
        Try again
      </a>
    </main>
  );
}

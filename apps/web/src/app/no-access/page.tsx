import { PORTAL_URL } from "@/lib/portal";

// Shown by middleware.ts to someone signed in to the portal without access to homenews.
export const dynamic = "force-dynamic";

export default function NoAccessPage() {
  return (
    <main className="mx-auto max-w-5xl px-6 py-16 text-center">
      <h2 className="text-xl font-semibold mb-2">No access to HomeNews</h2>
      <p className="text-muted-foreground mb-6">
        You're signed in, but HomeNews isn't one of your apps. A portal admin can give you access.
      </p>
      <a
        href={PORTAL_URL}
        className="text-sm underline text-muted-foreground hover:text-foreground"
      >
        Back to the portal
      </a>
    </main>
  );
}

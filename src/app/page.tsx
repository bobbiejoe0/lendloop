import { Show, SignInButton } from "@clerk/nextjs";
import Link from "next/link";
import { PublicToolList } from "@/components/tools/PublicToolList";

export default function HomePage() {
  return (
    <div className="flex flex-col gap-12">
      <section className="flex flex-col items-start gap-5 pt-6 sm:pt-12">
        <p className="rounded-full bg-brand-soft px-3 py-1 text-sm font-medium text-brand">
          Your neighbourhood tool shed
        </p>
        <h1 className="max-w-2xl text-4xl font-semibold tracking-tight sm:text-5xl">
          Borrow what you need. Lend what you don&apos;t.
        </h1>
        <p className="max-w-xl text-lg text-muted">
          LendLoop helps neighbours share drills, ladders, tents and stand mixers instead of buying
          one each. List what you own, ask to borrow for the dates you need, and get a friendly
          nudge when something is due back.
        </p>
        <Show
          when="signed-out"
          fallback={
            <Link
              href="/tools"
              className="inline-flex min-h-11 items-center rounded-lg bg-brand px-5 font-medium text-brand-contrast hover:bg-brand-strong"
            >
              Go to the tool board
            </Link>
          }
        >
          <SignInButton mode="modal" forceRedirectUrl="/tools">
            <button
              type="button"
              className="inline-flex min-h-11 items-center rounded-lg bg-brand px-5 font-medium text-brand-contrast hover:bg-brand-strong"
            >
              Sign in to lend or borrow
            </button>
          </SignInButton>
        </Show>
      </section>

      <section aria-labelledby="available-heading" className="flex flex-col gap-4">
        <div>
          <h2 id="available-heading" className="text-xl font-semibold">
            Available right now
          </h2>
          <p className="text-sm text-muted">
            A read-only preview. Sign in to see details and request a tool.
          </p>
        </div>
        <PublicToolList />
      </section>
    </div>
  );
}

"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { useMemo, useState } from "react";
import { api } from "@convex/_generated/api";
import { CATEGORY_LABELS, CONDITION_LABELS } from "@convex/lib/domain";
import { RequireProfile } from "@/components/auth/RequireProfile";
import { AvailabilityBadge } from "@/components/tools/AvailabilityBadge";
import { ToolForm } from "@/components/tools/ToolForm";
import { TrustedBadge } from "@/components/tools/TrustedBadge";
import { Alert, Badge, Button, Card, EmptyState, Loading, PageHeader } from "@/components/ui/primitives";
import { errorMessage } from "@/lib/errors";
import { localToday } from "@/lib/format";

type Listing = FunctionReturnType<typeof api.tools.myListings>[number];

export default function MyListingsPage() {
  return (
    <>
      <PageHeader title="My listings" description="Tools you are lending to the neighbourhood." />
      <RequireProfile>
        {(me) => (
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <ListingList />
            <aside className="lg:order-last">
              <Card>
                <h2 className="mb-1 font-semibold">List a tool</h2>
                {me.isTrustedLender && (
                  <p className="mb-3 flex items-center gap-2 text-sm text-muted">
                    You are a <TrustedBadge />
                  </p>
                )}
                <CreateListing />
              </Card>
            </aside>
          </div>
        )}
      </RequireProfile>
    </>
  );
}

function CreateListing() {
  const create = useMutation(api.tools.create);
  const [created, setCreated] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-3">
      <ToolForm
        submitLabel="Add listing"
        onSubmit={async (values) => {
          await create(values);
          setCreated(values.name);
        }}
      />
      {created && <Alert tone="info">&quot;{created}&quot; is now listed.</Alert>}
    </div>
  );
}

function ListingList() {
  const today = useMemo(() => localToday(), []);
  const listings = useQuery(api.tools.myListings, { today });
  if (listings === undefined) return <Loading label="Loading your listings" />;
  if (listings.length === 0) {
    return <EmptyState title="You have not listed anything yet">Use the form to add your first tool.</EmptyState>;
  }
  return (
    <ul className="flex flex-col gap-4" aria-label="Your listings">
      {listings.map((listing) => (
        <li key={listing._id}>
          <ListingCard listing={listing} />
        </li>
      ))}
    </ul>
  );
}

function ListingCard({ listing }: { listing: Listing }) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const update = useMutation(api.tools.update);
  const remove = useMutation(api.tools.remove);

  if (editing) {
    return (
      <Card>
        <h3 className="mb-3 font-semibold">Edit {listing.name}</h3>
        <ToolForm
          initial={{
            name: listing.name,
            category: listing.category,
            condition: listing.condition,
            description: listing.description,
          }}
          submitLabel="Save changes"
          onSubmit={async (values) => {
            await update({ toolId: listing._id, ...values });
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      </Card>
    );
  }

  async function onRemove() {
    if (!window.confirm(`Remove "${listing.name}"? Pending requests will be cancelled.`)) return;
    try {
      await remove({ toolId: listing._id });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-semibold">{listing.name}</h3>
        <AvailabilityBadge availability={listing.availability} />
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Badge>{CATEGORY_LABELS[listing.category]}</Badge>
        <Badge>Condition: {CONDITION_LABELS[listing.condition]}</Badge>
        {listing.pendingRequests > 0 && (
          <Link href="/incoming" className="rounded-full">
            <Badge tone="info">
              {listing.pendingRequests} pending {listing.pendingRequests === 1 ? "request" : "requests"}
            </Badge>
          </Link>
        )}
      </div>
      <p className="mt-3 text-sm text-muted">{listing.description}</p>
      <div className="mt-4 flex gap-2">
        <Button variant="secondary" onClick={() => setEditing(true)}>
          Edit
        </Button>
        <Button variant="danger" onClick={onRemove}>
          Remove
        </Button>
      </div>
      {error && (
        <div className="mt-3">
          <Alert>{error}</Alert>
        </div>
      )}
    </Card>
  );
}

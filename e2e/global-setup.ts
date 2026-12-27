import { createClerkClient } from "@clerk/backend";
import { clerkSetup } from "@clerk/testing/playwright";
import { E2E_USERS, loadLocalEnv } from "./env";

/** Prepare Clerk testing tokens and make sure the two test users exist. */
export default async function globalSetup() {
  loadLocalEnv();
  await clerkSetup();

  const clerk = createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY });
  for (const user of Object.values(E2E_USERS)) {
    const existing = await clerk.users.getUserList({ emailAddress: [user.email] });
    if (existing.data.length === 0) {
      await clerk.users.createUser({
        emailAddress: [user.email],
        firstName: user.firstName,
        skipPasswordRequirement: true,
      });
    }
  }
}

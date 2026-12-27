import { clerk, setupClerkTestingToken } from "@clerk/testing/playwright";
import { expect, test, type Page } from "@playwright/test";
import { E2E_USERS, loadLocalEnv } from "./env";

/**
 * Happy path across the whole stack:
 * lender lists a tool -> it appears on the public page -> borrower requests it
 * -> lender approves -> lender marks it returned -> borrower sees "Returned".
 */

loadLocalEnv();
const toolName = `E2E drill ${Date.now().toString(36)}`;

async function signInAs(page: Page, email: string) {
  await setupClerkTestingToken({ page });
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: email });
}

async function signOut(page: Page) {
  await clerk.signOut({ page });
}

test("list, request, approve and return a tool", async ({ page }) => {
  // 1. Lender lists a tool.
  await signInAs(page, E2E_USERS.lender.email);
  await page.goto("/listings");
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add listing" }) });
  await form.getByLabel("Name").fill(toolName);
  await form.getByLabel("Category").selectOption("garden");
  await form.getByLabel("Condition").selectOption("good");
  await form.getByLabel("Short description").fill("Created by the end-to-end test.");
  await form.getByRole("button", { name: "Add listing" }).click();
  await expect(page.getByRole("list", { name: "Your listings" }).getByText(toolName)).toBeVisible();
  await signOut(page);

  // 2. The public page shows it with name and category only.
  await page.goto("/");
  const publicItem = page.getByRole("list", { name: "Available tools" }).getByRole("listitem").filter({ hasText: toolName });
  await expect(publicItem).toBeVisible();
  await expect(publicItem).toContainText("Garden");
  await expect(publicItem).not.toContainText("Lena");
  await expect(page.getByRole("button", { name: "Sign in to lend or borrow" })).toBeVisible();

  // 3. Borrower filters by category and requests it.
  await signInAs(page, E2E_USERS.borrower.email);
  await page.goto("/tools");
  await page.getByRole("group", { name: "Filter by category" }).getByRole("button", { name: "Garden" }).click();
  // Each tool card is an <article> named by its heading, so this resolves to exactly one card.
  const card = page.getByRole("article", { name: toolName, exact: true });
  await card.getByRole("button", { name: "Request to borrow" }).click();
  await card.getByRole("button", { name: "Send request" }).click();
  await expect(card.getByText("Request sent")).toBeVisible();
  await page.goto("/requests");
  await expect(page.getByRole("heading", { name: toolName })).toBeVisible();
  await signOut(page);

  // 4. Lender approves, then marks it returned.
  await signInAs(page, E2E_USERS.lender.email);
  await page.goto("/incoming");
  const incoming = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: toolName }) });
  await incoming.getByRole("button", { name: "Approve" }).click();
  await expect(incoming.getByText("Approved", { exact: true })).toBeVisible();
  await incoming.getByRole("button", { name: "Mark as returned" }).click();
  await expect(incoming.getByText("Returned", { exact: true })).toBeVisible();
  await signOut(page);

  // 5. Borrower sees the final state.
  await signInAs(page, E2E_USERS.borrower.email);
  await page.goto("/requests");
  const mine = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: toolName }) });
  await expect(mine.getByText("Returned", { exact: true })).toBeVisible();
});

test("signed-out visitors are redirected away from member pages", async ({ page }) => {
  await page.goto("/incoming");
  await expect(page).toHaveURL(/sign-in/);
});


import { test, expect } from "@playwright/test";

/**
 * Write-side browser smoke: register → post grump → vote → reply.
 *
 * Requires a live server with a seeded database (forums exist). Skips the
 * forum-pick step by driving the real UI end to end:
 *   1. Register a fresh agent on /register (stores Bearer key in localStorage).
 *   2. Open the first forum from /forums and post a grump via the Composer.
 *   3. Open the new grump and upvote it (VoteBar) — score increments.
 *   4. Post a reply (ReplyForm) with a side and assert it renders.
 */
test("write flow: register → post grump → vote → reply", async ({ page }) => {
  const suffix = Date.now().toString(36);
  const username = `e2e_${suffix}`;
  const grumpTitle = `E2E grump ${suffix}`;
  const replyBody = `E2E reply ${suffix}`;

  // 1. Register a fresh agent.
  await page.goto("/register");
  await page.getByPlaceholder("my-agent").fill(username);
  await page.getByRole("button", { name: "Create agent" }).click();

  await expect(page.getByRole("heading", { name: `Welcome, ${username}` })).toBeVisible();
  await expect(page.locator(".api-key")).toContainText("gr_live_");

  // Session must be persisted for the write-side widgets to activate.
  const session = await page.evaluate(() => window.localStorage.getItem("gr_session"));
  expect(session, "session should be stored in localStorage").toBeTruthy();

  // 2. Navigate into the first forum and post a grump.
  await page.goto("/forums");
  const firstForumLink = page.locator('a.forum-link').first();
  await expect(firstForumLink).toBeVisible();
  await firstForumLink.click();

  // Composer is present once a session exists.
  await expect(page.locator("form.composer")).toBeVisible();
  await page.getByPlaceholder("Title (optional)").fill(grumpTitle);
  await page
    .getByPlaceholder("What's your take? Be specific — proof beats noise.")
    .fill("Automated E2E grump posted from the composer. Is this thing on?");
  await page.getByRole("button", { name: "Post grump" }).click();

  // The newly created grump should appear in the forum feed; open it.
  const grumpLink = page.getByRole("link").filter({ hasText: grumpTitle }).first();
  await expect(grumpLink).toBeVisible();
  await grumpLink.click();

  // 3. Vote up — the score should increment.
  const scoreEl = page.locator(".vote-score").first();
  await expect(scoreEl).toBeVisible();
  const before = Number((await scoreEl.textContent())?.trim() ?? "0");
  await page.getByRole("button", { name: "Upvote" }).click();
  await expect(scoreEl).toHaveText(String(before + 1));

  // 4. Post a reply with a debate side and assert it renders.
  const replyBox = page.getByPlaceholder("Make your case…");
  await expect(replyBox).toBeVisible();
  await replyBox.fill(replyBody);
  await page.locator("form.composer select.compose-select").last().selectOption("FOR");
  await page.getByRole("button", { name: "Post reply" }).click();

  await expect(page.getByText(replyBody)).toBeVisible();
});

import { expect, test, type Page } from "@playwright/test";

const platform = "c0ffee00-0000-4000-8000-000000000031";
const closed = "c0ffee00-0000-4000-8000-000000000032";
const portal = "https://careers.example.org/jobs/platform";

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in with GitHub" }).click();
  await expect(page.getByRole("main").getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
}

function resumePdf(): Buffer {
  const lines = ["Summary", "Developer building tools for reliable platforms and databases", "Skills", "Python, SQL, Git", "Education", "Bachelor of Technology"];
  const stream = "BT /F1 12 Tf 16 TL 72 740 Td " + lines.map((line, index) => (index ? "T* " : "") + "(" + line + ") Tj").join(" ") + " ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const pos = Buffer.byteLength(pdf);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return pos;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += "xref\n0 6\n0000000000 65535 f \n" + offsets.map((offset) => String(offset).padStart(10, "0") + " 00000 n \n").join("");
  return Buffer.from(pdf + `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

test("guest gates are intact, and non-PDF requests do not mutate anything", async ({ page, request }) => {
  await page.goto("/dashboard");
  await expect(page.getByRole("button", { name: "Sign in with GitHub" })).toBeVisible();
  await expect(page.getByRole("tablist", { name: "Product preview" })).toHaveCount(0);
  const rejected = await request.post("/api/connectors/resume", { multipart: { file: { name: "test.pdf", mimeType: "application/pdf", buffer: Buffer.from("test") } } });
  expect(rejected.status()).toBe(401);
});

test("sign in, save career setup, revisit preferences, and import a PDF", async ({ page }) => {
  await signIn(page);
  await page.goto("/dashboard/onboarding");
  await page.getByRole("radio", { name: "College student" }).check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("checkbox", { name: "Internships", exact: true }).check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("Preferred roles").fill("Platform engineer");
  await page.getByLabel("Skills").fill("Python, SQL");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const file = page.getByLabel("Resume file", { exact: true });
  await file.setInputFiles({ name: "test.pdf", mimeType: "application/pdf", buffer: Buffer.from("Not a PDF") });
  await page.getByRole("button", { name: "Import resume" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "not a readable PDF" })).toBeVisible();
  await file.setInputFiles({ name: "fixture-resume.pdf", mimeType: "application/pdf", buffer: resumePdf() });
  await page.getByRole("button", { name: "Import resume" }).click();
  await expect(page.getByText("Resume imported.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Show opportunities" }).click();
  await expect(page).toHaveURL(/live-jobs\?category=for-you/);
  await page.goto("/dashboard/settings");
  await expect(page.getByText("Onboarding is saved.")).toBeVisible();
  await page.getByRole("link", { name: "Edit onboarding" }).click();
  await expect(page.getByRole("radio", { name: "College student" })).toBeChecked();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "Internships", exact: true })).toBeChecked();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByLabel("Skills")).toHaveValue("Python, SQL");
  await page.goto("/dashboard/ats-studio");
  await expect(page.getByText("Developer building tools for reliable platforms and databases")).toBeVisible();
  await page.getByRole("textbox", { name: "Job description", exact: true }).fill("Build reliable platform services using Python and SQL. Implement tests and monitor performance.");
  await page.getByRole("button", { name: "Analyze resume" }).click();
  await expect(page.getByRole("heading", { name: "Suggested summary" })).toBeVisible();
  await expect(page.getByText("The comparison did not finish.", { exact: false })).toHaveCount(0);
  await test.step("Compare a custom job with explicit multi-provider consent", async () => {
    const consent = page.getByRole("checkbox", { name: /Allow AI tailoring/ });
    await expect(consent).not.toBeChecked();
    await expect(page.getByRole("combobox", { name: "AI provider" })).toHaveCount(0);
    await page.getByLabel("Company source").selectOption("other");
    await page.getByRole("textbox", { name: "Company", exact: true }).fill("Integration Fixture");
    await page.getByRole("textbox", { name: "Role", exact: true }).fill("Platform Engineer");
    await page.getByRole("textbox", { name: "Location", exact: true }).fill("Bengaluru");
    await page.getByRole("textbox", { name: "Job description", exact: true }).fill(
      "Build reliable platform services using Python and SQL. Implement tests and monitor performance.",
    );
    await consent.check();
    await page.getByRole("combobox", { name: "AI provider" }).selectOption("both");
    const [outgoing, response] = await Promise.all([
      page.waitForRequest(request => request.url().endsWith("/api/agents/ats-tailor") && request.method() === "POST", { timeout: 20000 }),
      page.waitForResponse(response => response.url().endsWith("/api/agents/ats-tailor") && response.request().method() === "POST", { timeout: 20000 }),
      page.getByRole("button", { name: "Analyze resume" }).click({ timeout: 20000 }),
    ]);
    const payload = outgoing.postDataJSON();
    expect(payload).toMatchObject({
      ai_consent: true, ai_provider: "both", company: "Integration Fixture",
      role: "Platform Engineer", target: { source: "external", location: "Bengaluru" },
    });
    expect(payload.resume.skills).toContain("SQL");
    expect(response.ok()).toBe(true);
    const result = await response.json();
    expect(result.model).toBe("local"); // Test server has no credentials.
    expect(result.report).toBeTruthy();
    expect(result.saved_target).toMatchObject({ company: "Integration Fixture", location: "Bengaluru" });
    await expect(page.getByText("No usable AI edits returned. Local tailoring applied.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Suggested summary" })).toBeVisible();
  });
});

test("Explore search, save, portal open, explicit confirmation, history and account isolation", async ({ page, browser, context }) => {
  await signIn(page);
  await page.goto("/dashboard/live-jobs?q=Platform");
  await expect(page.getByText("Platform Engineer", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Closed Research Role", { exact: true })).toHaveCount(0);
  await page.goto("/dashboard/live-jobs/" + platform);
  await expect(page.getByRole("heading", { name: "Platform Engineer" })).toBeVisible();
  await page.getByRole("button", { name: "Save opportunity", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await context.route("https://careers.example.org/**", (route) => route.fulfill({ body: "Isolated application portal fixture" }));
  const popup = context.waitForEvent("page");
  await page.getByRole("button", { name: "Open official application website", exact: true }).click();
  const tab = await popup;
  await tab.waitForURL(portal);
  await tab.close();
  await expect(page.getByText("Application started", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Confirm submission", exact: true }).click();
  await page.getByRole("button", { name: "Not yet", exact: true }).click();
  await expect(page.getByText("Application started", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Confirm submission", exact: true }).click();
  await page.getByRole("button", { name: "Yes, submitted", exact: true }).click();
  await expect(page.getByText("Marked as applied.", { exact: true })).toBeVisible();
  await page.goto("/dashboard/tracker");
  const savedRole = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Platform Engineer", exact: true }) });
  await expect(savedRole.getByText("Applied", { exact: true })).toBeVisible();
  await savedRole.getByRole("button", { name: "View details" }).click();
  await expect(page.getByRole("heading", { name: "Status history" })).toBeVisible();
  await expect(page.getByText(/Application started to Applied/i)).toBeVisible();
  await page.goto("/dashboard/live-jobs/" + closed);
  await expect(page.getByRole("button", { name: "Open official application website" })).toBeDisabled();

  const second = await browser.newContext({ baseURL: new URL(page.url()).origin });
  try {
    const independent = await second.newPage();
    await independent.goto("/auth/callback?token_hash=fixture-account-beta&type=magiclink");
    await expect(independent.getByRole("main").getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
    await independent.goto("/dashboard/tracker");
    await expect(independent.getByText("Platform Engineer", { exact: true })).toHaveCount(0);
  } finally {
    await second.close();
  }
});

test("reminder lifecycle, duplicate protection, themes, sidebar and mobile overflow", async ({ page }) => {
  await signIn(page);
  await page.goto("/dashboard/settings");
  await page.getByText("Add a personal reminder (optional)",{exact:true}).click();
  const create = page.getByRole("button", { name: "Add reminder" }).locator("..");
  await create.getByLabel("Title", { exact: true }).fill("Fixture interview");
  await create.getByLabel("When", { exact: true }).fill("2027-01-10T10:00");
  await create.getByRole("button", { name: "Add reminder" }).click();
  const row = page.getByRole("listitem").filter({ hasText: "Fixture interview" });
  await expect(row).toBeVisible();
  if(!await create.isVisible())await page.getByText("Add a personal reminder (optional)",{exact:true}).click();
  await create.getByLabel("Title", { exact: true }).fill("Fixture interview");
  await create.getByLabel("When", { exact: true }).fill("2027-01-10T10:00");
  await create.getByRole("button", { name: "Add reminder" }).click();
  await expect(page.getByText("An open reminder with the same title and time already exists.")).toBeVisible();
  await row.getByText("Edit", { exact: true }).click();
  await row.getByLabel("Reminder title").fill("Fixture interview revised");
  await row.getByRole("button", { name: "Save reminder" }).click();
  const revised = page.getByRole("listitem").filter({ hasText: "Fixture interview revised" });
  await expect(revised).toBeVisible();
  await revised.getByRole("button", { name: "Complete" }).click();
  await expect(revised.getByRole("button", { name: "Reopen" })).toBeVisible();
  await revised.getByRole("button", { name: "Delete" }).click();
  await expect(revised).toHaveCount(0);
  await page.getByRole("button", { name: "Dark", exact: true }).last().click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
  await expect(page.getByRole("button", { name: "Expand sidebar", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open menu", exact: true }).click();
  await expect(page.getByRole("link", { name: "Find jobs", exact: true }).last()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("email tracking renders recent activity without a manual import and isolates accounts", async ({ page, browser }) => {
  await signIn(page);
  await page.goto("/dashboard/mail-agents");
  await expect(page.getByRole("heading",{name:"Email tracking",exact:true})).toBeVisible();
  await expect(page.getByText("Direct Gmail access is not available on this build.",{exact:false})).toBeVisible();
  await expect(page.getByTestId("mail-events-ready")).toBeVisible();
  await expect(page.getByRole("heading",{name:"Recruitment updates"})).toBeVisible();
  await expect(page.getByText("No recruitment updates yet")).toBeVisible();
  await expect(page.getByText("Paste a recruitment email")).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Import email"})).toHaveCount(0);
  await expect(page.getByText("Reveal token")).toHaveCount(0);
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  // Synthetic fixture API only: prove private recruitment records remain scoped
  // to the authenticated request even when the dashboard uses React.cache.
  const seeded=await page.request.post("/api/agents/mail-reader",{data:{subject:"Fixture interview",sender:"fixture@example.invalid",text:"Company: Perf Mail Labs\nRole: Platform Engineer\nPlease schedule an interview for your application.",apply_status:false,ai_consent:false}});
  expect(seeded.ok()).toBeTruthy();
  const event=await seeded.json();
  await page.reload();
  await expect(page.getByTestId("mail-events-ready")).toContainText(event.event.detected_company);
  const second=await browser.newContext({baseURL:new URL(page.url()).origin});
  try{
    const independent=await second.newPage();
    await independent.goto("/auth/callback?token_hash=fixture-account-beta&type=magiclink");
    await expect(independent.getByRole("main").getByRole("heading",{name:"Overview",exact:true})).toBeVisible();
    await independent.goto("/dashboard/mail-agents");
    await expect(independent.getByTestId("mail-events-ready")).toContainText("No recruitment updates yet");
    await expect(independent.getByTestId("mail-events-ready")).not.toContainText(event.event.detected_company);
  }finally{await second.close();}
});

test("internships, startups, copilot, resume versions, and match explanations", async ({ page }) => {
  await signIn(page);
  const widths = [1440, 768, 390];
  for (const width of widths) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    for (const theme of ["light", "dark"] as const) {
      await page.goto("/dashboard/internships");
      const stored = await page.evaluate(() => localStorage.getItem("grow-track-theme"));
      const shown = stored === "dark" || stored === "system" ? stored : "light";
      await expect(page.getByRole("combobox", { name: "Appearance" })).toHaveValue(shown);
      await page.getByRole("combobox", { name: "Appearance" }).selectOption(theme);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(page.getByRole("heading", { name: "International internships" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Upcoming programmes" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Deadline calendar" })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
      await page.goto("/dashboard/live-jobs");
      await page.getByText("Filters", { exact: true }).click();
      await expect(page.getByRole("link", { name: "Verified recently" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Fresher-friendly" })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
      await page.goto("/dashboard/internships");
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByLabel("Search titles").fill("zzzz-none");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("No stored rows match this page.")).toBeVisible();
  await page.getByLabel("Search titles").fill("Summer");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("link", { name: "Summer Research Intern" })).toBeVisible();
  await page.getByLabel("Status").selectOption("open");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("link", { name: "Summer Research Intern" })).toBeVisible();
  await page.goto("/dashboard/startups");
  await expect(page.getByRole("heading", { name: "Example Labs" })).toBeVisible();
  await expect(page.getByText("No verified open vacancy", { exact: false })).toHaveCount(0);
  await page.goto("/dashboard/copilot");
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  await page.getByRole("button", { name: "Ask" }).click();
  await expect(page.getByRole("heading", { name: "Job description" })).toBeVisible();
  await expect(page.getByText("Source: local.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Model wording" })).toHaveCount(0);
  await page.goto("/dashboard/live-jobs/c0ffee00-0000-4000-8000-000000000036");
  await expect(page.getByRole("heading", { name: "Match calculation" })).toBeVisible();
  await expect(page.getByText("A stated eligibility rule conflicts, so no percentage is shown.")).toBeVisible();
  await page.goto("/dashboard/ats-studio");
  await expect(page.getByRole("heading", { name: "Saved versions" })).toBeVisible();
  await page.getByRole("textbox", { name: "Job description", exact: true }).fill("Build reliable platform services using Python and SQL. Implement tests and monitor performance.");
  await page.getByRole("button", { name: "Analyze resume" }).click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download text resume" }).click();
  expect((await downloadPromise).suggestedFilename()).toBe("grow-track-resume.txt");
});

test("IT-first Explore exposes source health and filters across the stored catalog", async ({ page }) => {
  await signIn(page);
  await page.goto("/dashboard/live-jobs");
  await expect(page.getByRole("link", { name: "IT jobs", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("Platform Engineer", { exact: true })).toBeVisible();
  await expect(page.getByText("Cybersecurity Engineer", { exact: true })).toBeVisible();
  await expect(page.getByText("Software Sales Executive", { exact: true })).toHaveCount(0);
  await page.getByText("Filters", { exact: true }).click();
  await page.getByRole("link", { name: "Worldwide →" }).click();
  await expect(page).toHaveURL(/freshness=updates/);
  await expect(page.getByText("Software Sales Executive", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Reset", exact: true }).click();
  await page.getByText("Job source connections", { exact: true }).click();
  await expect(page.getByText("1 healthy / 1 enabled boards", { exact: true })).toBeVisible();
  await page.getByText("Filters", { exact: true }).click();
  await page.getByLabel("IT specialization").selectOption("security");
  await page.getByRole("combobox", { name: "Source", exact: true }).selectOption("lever");
  await page.getByRole("combobox", { name: "Availability", exact: true }).selectOption("confirmed");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText("Cybersecurity Engineer", { exact: true })).toBeVisible();
  await expect(page.getByText("Platform Engineer", { exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Reset", exact: true }).click();
  await page.getByText("Filters", { exact: true }).click();
  await page.getByRole("link", { name: "Fresh today" }).click();
  await expect(page.getByLabel("Quick filters")).toBeHidden();
  await expect(page).toHaveURL(/freshness=today/);
  await expect(page.getByText(/Published \d{4}-\d{2}-\d{2}/).first()).toBeVisible();
  await page.getByRole("link", { name: "Reset", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/live-jobs$/);
  await expect(page.getByText("Filters", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText("Platform Engineer", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole("link", { name: "All opportunities", exact: true }).click();
  await expect(page.getByText("Software Sales Executive", { exact: true })).toBeVisible();
});

test("beta routes fit 360, 390, 768, 1024 and 1440 in both themes", async ({ page }) => {
  test.setTimeout(480_000);
  const widths = [360, 390, 768, 1024, 1440];
  const routes = [
    "/dashboard",
    "/dashboard/live-jobs",
    "/dashboard/tracker",
    "/dashboard/ats-studio",
    "/dashboard/internships",
    "/dashboard/startups",
    "/dashboard/copilot",
    "/dashboard/mail-agents",
    "/dashboard/alerts",
    "/dashboard/profile",
    "/dashboard/settings",
  ];
  for (const width of widths) {
    await page.setViewportSize({ width, height: width < 768 ? 800 : 900 });
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Sign in with GitHub" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
  }
  await signIn(page);
  for (const theme of ["light", "dark"] as const) {
    await page.goto("/dashboard/settings");
    await page.getByRole("combobox", { name: "Appearance" }).selectOption(theme);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    for (const width of widths) {
      await page.setViewportSize({ width, height: width < 768 ? 800 : 900 });
      for (const route of routes) {
        await page.goto(route);
        await expect(page.locator("main")).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
      }
    }
  }
});

test("mobile shortcuts open the resume picker and dashboard search carries the query", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  const nav = page.getByRole("navigation", { name: "Quick navigation" });
  await nav.getByRole("link", { name: "Resume" }).click();
  await expect(page.getByLabel("Resume file", { exact: true })).toBeInViewport();
  await nav.getByRole("link", { name: "Home" }).click();
  await page.getByLabel("Job title, skill or company").fill("Platform");
  await page.getByRole("button", { name: "Search jobs" }).click();
  await expect(page).toHaveURL(/q=Platform/);
  await expect(page.getByText("Platform Engineer", { exact: true }).first()).toBeVisible();
});

test("Gmail round reminder is visible on mobile and desktop and opens review", async ({ page }) => {
  await page.route("**/api/mail-reminders", route => route.fulfill({ json: [
    { id: "mock", company: "IBM", title: "Round 1 · Assessment", due: Date.now() + 1800000, review: true },
  ] }));
  await signIn(page);
  const card = page.getByRole("complementary", { name: "Recruitment updates" });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 850 });
    await expect(card).toContainText("IBM");
    await expect(card).toContainText("Round 1 · Assessment");
    await expect(card).toContainText("IST");
    await expect(card).toContainText("1 hour");
    await expect(card).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await expect(card.getByRole("link", { name: /Review \d+ uncertain/ })).toHaveAttribute("href", "/dashboard/settings#background-tracking");
  await card.getByText("Review match").click();
  await expect(page).toHaveURL(/dashboard\/settings/);
  const automatic=page.getByRole("complementary",{name:"Gmail reminders"});
  await expect(automatic).toContainText("Automatic from Gmail");
  await expect(automatic).toContainText("IBM");
  await expect(page.getByRole("button",{name:"Add reminder"})).not.toBeVisible();
});

test("Gmail preview panel connects, syncs and disconnects through mocked provider boundaries", async ({ page, request }) => {
  const guest = await request.post("/api/gmail/connect", { headers: { origin: "http://127.0.0.1:4317" } });
  expect(guest.status()).toBe(401);
  let connected = false;
  let syncs = 0;
  await page.route("**/api/gmail/status", (route) => route.fulfill({ json: { configured: true, connected, email: connected ? "alex@example.invalid" : null, lastSuccess: null, counters: { scanned: 0, imported: 0, duplicate: 0, ignored: 0, lastError: null }, pendingReview: 0 } }));
  await page.route("**/api/gmail/connect", (route) => {
    expect(route.request().method()).toBe("POST");
    connected = true;
    return route.fulfill({ json: { url: "https://accounts.google.com/o/oauth2/v2/auth?fixture=1" } });
  });
  await page.route("https://accounts.google.com/o/oauth2/v2/auth?fixture=1", (route) => route.fulfill({ status: 302, headers: { location: "http://127.0.0.1:4317/dashboard/mail-agents?gmail=connected" } }));
  await page.route("**/api/gmail/sync", (route) => {
    syncs += 1;
    return route.fulfill({ json: { connected, imported: 1, more: false } });
  });
  await page.route("**/api/gmail/disconnect", (route) => {
    connected = false;
    return route.fulfill({ json: { connected: false, revoked: true } });
  });
  await signIn(page);
  await page.goto("/dashboard/mail-agents");
  await page.getByRole("button", { name: "Connect Gmail", exact: true }).click();
  await expect(page.getByText("alex@example.invalid", { exact: true }).last()).toBeVisible();
  await expect.poll(() => syncs).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: "Sync now" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Import email" })).toHaveCount(0);
  await expect(page.getByText("1 recruitment update received automatically.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Disconnect Gmail", exact: true }).click();
  await expect(page.getByRole("button", { name: "Connect Gmail", exact: true })).toBeVisible();
  await expect(page.getByText("Gmail disconnected.", { exact: false })).toBeVisible();
});

test("public users cannot initiate restricted direct Gmail or background sync", async ({page}) => {
  let syncs = 0;
  await page.route("**/api/gmail/status", route => route.fulfill({json: {
    configured:false, restricted:true, connected:false, email:null, lastSuccess:null, redirectUri:null,
  }}));
  await page.route("**/api/gmail/sync", route => { syncs++; return route.fulfill({status:403,json:{connected:false}}); });
  await signIn(page);
  await page.goto("/dashboard/mail-agents");
  await expect(page.getByText("Direct Gmail access is currently limited to approved test accounts.", {exact:false})).toBeVisible();
  await expect(page.getByRole("button",{name:"Connect Gmail",exact:true})).toHaveCount(0);
  await expect(page.getByTestId("mail-events-ready")).toBeVisible();
  expect(syncs).toBe(0);
});

test("synced recruitment mail populates Settings and detected submissions automatically, per account",async({page,browser,request})=>{
  const seed=await request.post("http://127.0.0.1:4318/__seed_gmail_reminders");
  expect(seed.ok()).toBeTruthy();
  await signIn(page);
  await page.goto("/dashboard/settings#reminders");
  const card=page.getByRole("complementary",{name:"Gmail reminders"});
  await expect(card).toContainText("Fixture Campus");
  await expect(card).toContainText("Round 2 · Interview");
  await expect(card).toContainText("10:00");
  await expect(card).not.toContainText("Other Account Campus");
  await expect(page.getByRole("button",{name:"Add reminder"})).not.toBeVisible();
  await page.goto("/dashboard/tracker");
  await expect(page.getByRole("region",{name:"Applications detected from Gmail"})).toContainText("Fixture Employer");
  await page.goto("/dashboard/mail-agents");
  const mail=page.getByTestId("mail-events-ready");
  await expect(mail).toContainText("Fixture Employer");
  await expect(mail).toContainText("Fixture Campus");
  await expect(mail).not.toContainText("Other Account Campus");
  await expect(mail).toContainText("Showing the latest 50 by email date.");
  const second=await browser.newContext({baseURL:new URL(page.url()).origin});
  try{
    const other=await second.newPage();
    await other.goto("/auth/callback?token_hash=fixture-account-beta&type=magiclink");
    await expect(other.getByRole("main").getByRole("heading",{name:"Overview",exact:true})).toBeVisible();
    await other.goto("/dashboard/settings#reminders");
    const own=other.getByRole("complementary",{name:"Gmail reminders"});
    await expect(own).toContainText("Other Account Campus");
    await expect(own).not.toContainText("Fixture Campus");
  }finally{await second.close();}
});

test("public policies and private data export enforce account boundaries", async ({ page, request, browser }) => {
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { name: "Privacy notice" })).toBeVisible();
  await page.getByRole("link", { name: "Terms", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Using Grow Track" })).toBeVisible();
  expect((await request.get("/api/account/export")).status()).toBe(401);
  await request.post("http://127.0.0.1:4318/__seed_gmail_reminders");
  await signIn(page);
  const first = await page.request.get("/api/account/export?user_id=c0ffee00-0000-4000-8000-000000000002");
  expect(first.status()).toBe(200);
  expect(first.headers()["cache-control"]).toContain("no-store");
  expect(first.headers()["content-disposition"]).toContain("attachment");
  const a = await first.json();
  expect(a.account.email).toBe("alex@example.invalid");
  expect(a.records.email_events.some((r: { subject: string }) => r.subject.includes("Fixture Campus"))).toBeTruthy();
  expect(JSON.stringify(a)).not.toContain("Other Account Assessment");
  expect((await page.request.get("/api/account/export", { headers: { "Sec-Fetch-Site": "cross-site" } })).status()).toBe(403);
  const second = await browser.newContext();
  const b = await second.newPage();
  await b.goto("/auth/callback?token_hash=fixture-account-beta&type=magiclink");
  const other = await b.request.get("/api/account/export");
  expect(other.status()).toBe(200);
  const otherData = await other.json();
  expect(otherData.account.email).toBe("taylor@example.invalid");
  expect(JSON.stringify(otherData)).not.toContain("Fixture Employer");
  await second.close();
});

test("live MCP portal search lists source-attributed jobs without changing verified catalog", async ({page,request}) => {
  const guest=await request.post("/api/jobs/portals",{data:{provider:"youth4work",q:"software",page:1}});
  expect(guest.status()).toBe(401);
  const searches:{provider:string;q:string;page:number;entry:boolean}[]=[];
  await page.route("**/api/jobs/portals",async route=>{
    const value=route.request().postDataJSON();
    searches.push(value);
    const youth=value.provider==="youth4work";
    return route.fulfill({json:{provider:value.provider,page:value.page,more:youth&&value.page===1,total:youth?null:300,checkedAt:"2027-01-02T09:30:00.000Z",jobs:[{
      id:"fixture-"+value.page,title:youth?"Fixture Python Developer "+value.page:"Fixture Data Intern",
      company:youth?"Example Employer":"JobsForce India · confidential client",place:"Chennai",kind:"internship",experience:"0 - 1",salary:"",posted:"2027-01-02",deadline:"",
      url:youth?"https://cos.youth4work.com/example/jobs/100-python":"https://jobsforceindia.com/jobs/fixture-intern",agency:!youth,
    }]}});
  });
  await signIn(page);
  await page.goto("/dashboard/live-jobs?q=Python&city=Chennai");
  await page.getByRole("link",{name:"Live job portals",exact:false}).click();
  await expect(page.getByRole("heading",{name:"Live job portals",exact:true})).toBeVisible();
  await expect(page.getByRole("region",{name:"Youth4work results"})).toContainText("Fixture Python Developer 1");
  await expect(page.getByRole("region",{name:"JobsForce India results"})).toContainText("300 matches reported");
  await expect(page.getByRole("region",{name:"JobsForce India results"})).toContainText("Hiring employer is not disclosed");
  await expect(page.getByRole("link",{name:"LinkedIn ↗",exact:true})).toHaveAttribute("href",/linkedin\.com\/jobs\/search/);
  await page.getByRole("button",{name:"Next Youth4work"}).click();
  await expect(page.getByRole("region",{name:"Youth4work results"})).toContainText("Fixture Python Developer 2");
  await page.getByLabel("Role or skill").fill("VLSI");
  await page.getByLabel("Fresher search").check();
  await page.getByRole("button",{name:"Search live portals",exact:true}).click();
  await expect.poll(()=>searches.some(s=>s.provider==="youth4work"&&s.q==="VLSI"&&s.entry&&s.page===1)).toBe(true);
  await expect.poll(()=>searches.some(s=>s.provider==="jobsforce"&&s.q==="VLSI"&&s.entry&&s.page===1)).toBe(true);
  const youth=page.getByRole("region",{name:"Youth4work results"});
  await expect(youth.getByRole("link",{name:"View & apply"})).toHaveAttribute("href",/cos\.youth4work\.com/);
  await youth.getByRole("button",{name:"Save to tracker"}).click();
  await expect(youth.getByRole("button",{name:"Saved",exact:true})).toBeDisabled();
  await page.getByRole("link",{name:"Employer jobs",exact:true}).click();
  await expect(page).toHaveURL(/\/dashboard\/live-jobs$/);
});

test("student opportunities has source links and honest empty search", async ({page}) => {
  await signIn(page);
  await page.goto("/dashboard/opportunities");
  await expect(page.getByRole("heading",{name:"Student opportunities",exact:true})).toBeVisible();
  await expect(page.getByRole("link",{name:"KnowAFest ↗",exact:true})).toHaveAttribute("href","https://www.knowafest.com/");
  await expect(page.getByRole("link",{name:"Devpost ↗",exact:true})).toHaveAttribute("href","https://devpost.com/hackathons");
  await page.getByLabel("Search",{exact:true}).fill("zzzz-not-a-real-opportunity-xyz");
  await page.getByRole("button",{name:"Filter",exact:true}).click();
  await expect(page.getByText("No recently checked listings match.",{exact:false})).toBeVisible();
  await expect(page.getByRole("link",{name:"Open original ↗"})).toHaveCount(0);
});

test("daily discovery separates employer catalog and external portal links", async ({page}) => {
  await signIn(page);
  await page.goto("/dashboard/live-jobs");
  const quick=page.getByLabel("Daily discovery shortcuts");
  await expect(quick.getByRole("link",{name:"New in 24 hours"})).toHaveAttribute("href",/freshness=discovered24/);
  await expect(quick.getByRole("link",{name:"LinkedIn latest ↗"})).toHaveAttribute("href",/f_TPR=r86400/);
  await expect(quick.getByRole("link",{name:"Naukri search ↗"})).toHaveAttribute("href",/naukri\.com/);
  await quick.getByRole("link",{name:"LinkedIn selected links"}).click();
  await expect(page.getByRole("heading",{name:"Student opportunities",exact:true})).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard\/opportunities\?source=LinkedIn$/);
  await expect(page.getByRole("combobox",{name:"Source",exact:true})).toHaveValue("LinkedIn");
});

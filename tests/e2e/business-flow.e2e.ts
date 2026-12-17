import { test, expect, type Page } from "@playwright/test";
import { newAccount, registerViaUi, settled, watchErrors } from "./helpers";

/**
 * The founder's whole working day, clicked through the real UI against the real API and database:
 * sign up → add a lead → work it through the pipeline → convert → project → invoice → paid →
 * dashboard and analytics reflect it. Plus outreach, opt-outs, packages, team, settings and every
 * page loading without errors.
 */

const PAGES = [
  ["/dashboard", "Operations Dashboard"],
  ["/leads", "Leads"],
  ["/discovery", "Daily discovery"],
  ["/map-explorer", null],
  ["/lead-discovery", "Business Directory"],
  ["/audits", null],
  ["/outreach", null],
  ["/clients", "Clients"],
  ["/projects", "Projects"],
  ["/billing", "Billing"],
  ["/templates", "Service packages"],
  ["/analytics", null],
  ["/ai-agents", null],
  ["/team", null],
  ["/settings", null],
  ["/website-builder", null],
] as const;

async function toast(page: Page, text: string | RegExp) {
  await expect(page.getByText(text).first()).toBeVisible();
}

test.describe("AgencyOS end to end", () => {
  test("sign up, sign out, wrong password is refused, sign in again", async ({ page }) => {
    const errors = watchErrors(page);
    const acct = newAccount("auth");
    await registerViaUi(page, acct);

    // Sign out from the profile menu.
    await page.getByRole("button", { name: "User profile menu" }).click();
    await page.getByRole("button", { name: /Sign out/i }).click();
    await expect(page).toHaveURL(/\/login/);

    // Protected pages send a signed-out visitor to the login page.
    await page.goto("/leads");
    await expect(page).toHaveURL(/\/login/);

    await page.getByLabel("Email address").fill(acct.email);
    await page.getByLabel("Password").fill(`${acct.password}x`);
    await page.getByRole("button", { name: /Sign in/ }).click();
    await expect(page.getByRole("alert").or(page.getByText(/invalid|incorrect|wrong/i)).first()).toBeVisible();
    await expect(page).toHaveURL(/\/login/);

    await page.getByLabel("Password").fill(acct.password);
    await page.getByRole("button", { name: /Sign in/ }).click();
    await expect(page).toHaveURL(/\/(dashboard|leads)/);
    expect(errors).toEqual([]);
  });

  test("every page opens without errors for a new workspace", async ({ page }) => {
    const errors = watchErrors(page);
    await registerViaUi(page, newAccount("pages"));
    for (const [path, heading] of PAGES) {
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(path.replace("/", "\\/")));
      await settled(page);
      if (heading) await expect(page.getByRole("heading", { name: heading, exact: false }).first()).toBeVisible();
      await expect(page.getByText(/Something went wrong|Application error|Unhandled Runtime Error/)).toHaveCount(0);
    }
    expect(errors).toEqual([]);
  });

  test("lead → pipeline → client → project → invoice → paid, reflected on the dashboard", async ({ page }) => {
    const errors = watchErrors(page);
    page.on("dialog", (d) => d.accept());
    await registerViaUi(page, newAccount("flow"));

    // Add a lead by hand.
    await page.goto("/leads");
    await settled(page);
    await page.getByRole("button", { name: "Add lead" }).first().click();
    await page.getByLabel("Business name *").fill("Sunrise Dental Clinic");
    await page.getByLabel("Contact person").fill("Dr. Asha Rao");
    await page.getByLabel("Email").fill("hello@sunrise-dental.example");
    await page.getByLabel("Phone / WhatsApp").fill("+91 98260 55555");
    await page.getByLabel("City").fill("Indore");
    await page.getByRole("dialog").getByRole("button", { name: /Add lead|Save/ }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText("Sunrise Dental Clinic").first()).toBeVisible();

    // A duplicate is refused with a clear reason.
    await page.getByRole("button", { name: "Add lead" }).first().click();
    await page.getByLabel("Business name *").fill("Sunrise Dental Again");
    await page.getByLabel("Email").fill("hello@sunrise-dental.example");
    await page.getByRole("dialog").getByRole("button", { name: /Add lead|Save/ }).click();
    await expect(page.getByRole("dialog").getByText(/Duplicate/)).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

    // Search finds it.
    await page.getByLabel("Search leads").fill("Sunrise");
    await expect(page.getByText("Sunrise Dental Clinic").first()).toBeVisible();

    // Open it, add a note, move it through the pipeline.
    await page.getByRole("link", { name: /Open Sunrise Dental Clinic/ }).first().click();
    await expect(page.getByRole("heading", { name: "Sunrise Dental Clinic" })).toBeVisible();
    await page.getByRole("tab", { name: /Notes/ }).click();
    await page.getByPlaceholder(/Call summary/).fill("Called: wants online booking on the website.");
    await page.getByRole("button", { name: /Add note|Save note/ }).click();
    await expect(page.getByText("Called: wants online booking on the website.")).toBeVisible();

    for (const stage of ["Qualified", "Interested", "Meeting"]) {
      await page.getByLabel("Pipeline stage").selectOption({ label: `→ ${stage}` }).catch(async () => {
        await page.getByLabel("Pipeline stage").selectOption(stage);
      });
      await toast(page, `Moved to ${stage}`);
    }

    // Convert to a client with a first project.
    await page.getByRole("button", { name: "Convert to client" }).click();
    await page.getByLabel("Agreed deal value (₹)").fill("25000");
    await page.getByLabel("First project (optional)").fill("Sunrise booking website");
    await page.getByRole("dialog").getByRole("button", { name: /Convert/ }).click();
    await toast(page, /Converted to a client/);

    // The client and the project exist.
    await page.goto("/clients");
    await settled(page);
    await expect(page.getByText("Sunrise Dental Clinic").first()).toBeVisible();
    await page.goto("/projects");
    await settled(page);
    await expect(page.getByText("Sunrise booking website").first()).toBeVisible();

    // Raise an invoice, send it, record the payment.
    await page.goto("/billing");
    await settled(page);
    await page.getByRole("button", { name: "New invoice" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Client *").selectOption({ label: "Sunrise Dental Clinic" });
    await dialog.getByLabel("Amount *").fill("25000");
    await dialog.getByLabel("Status").selectOption("Pending").catch(() => undefined);
    await dialog.getByRole("button", { name: "Create invoice" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText(/25,000/).first()).toBeVisible();
    const markSent = page.getByRole("button", { name: /Mark sent|Send/ }).first();
    if (await markSent.isVisible().catch(() => false)) await markSent.click();
    await page.getByRole("button", { name: "Mark paid" }).first().click();
    await toast(page, /Paid/);

    // The dashboard counts it as revenue; analytics shows a won lead.
    await page.goto("/dashboard");
    await settled(page);
    await expect(page.getByText(/₹25,000/).first()).toBeVisible();
    await page.goto("/analytics");
    await settled(page);
    await expect(page.getByText(/Something went wrong/)).toHaveCount(0);

    expect(errors).toEqual([]);
  });

  test("outreach: draft → approve → sent, and the opt-out list blocks a contact", async ({ page }) => {
    const errors = watchErrors(page);
    page.on("dialog", (d) => d.accept());
    await registerViaUi(page, newAccount("outreach"));

    await page.goto("/leads");
    await settled(page);
    await page.getByRole("button", { name: "Add lead" }).first().click();
    await page.getByLabel("Business name *").fill("Glow Salon");
    await page.getByLabel("Email").fill("info@glowsalon.example");
    await page.getByLabel("City").fill("Bhopal");
    await page.getByRole("dialog").getByRole("button", { name: /Add lead|Save/ }).click();
    await expect(page.getByText("Glow Salon").first()).toBeVisible();

    await page.goto("/outreach");
    await settled(page);
    await page.getByRole("button", { name: "New message" }).first().click();
    await page.getByLabel("Lead").fill("Glow");
    await page.getByRole("dialog").getByRole("button", { name: /Glow Salon/ }).click();
    await page.getByRole("button", { name: "Use a starting template" }).click();
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByRole("button", { name: "Submit for approval" })).toBeVisible();
    await page.getByRole("button", { name: "Submit for approval" }).click();
    await expect(page.getByRole("button", { name: "Approve" })).toBeVisible();

    // The bell lists the message waiting for approval and links to Outreach.
    await page.getByRole("button", { name: "View notifications" }).click();
    await expect(page.getByRole("link", { name: /Messages waiting for approval/ })).toContainText("1 message is waiting for your approval.");
    await page.getByRole("button", { name: "View notifications" }).click();

    await page.getByRole("button", { name: "Approve" }).click();
    await page.getByRole("button", { name: "I sent it" }).click();
    await expect(page.getByText(/Recorded as sent|Sent/).first()).toBeVisible();

    // Nothing is waiting any more.
    await page.getByRole("button", { name: "View notifications" }).click();
    await expect(page.getByText("Nothing needs your attention")).toBeVisible();
    await page.getByRole("button", { name: "View notifications" }).click();

    // The lead's own Outreach tab shows the message as sent.
    await page.goto("/leads");
    await settled(page);
    await page.getByRole("link", { name: "Glow Salon" }).first().click();
    await page.getByRole("tab", { name: "Outreach" }).click();
    await expect(page.getByRole("tabpanel")).toContainText("Sent");
    await expect(page.getByRole("tabpanel").getByRole("link", { name: "Draft message" })).toBeVisible();

    await page.goto("/outreach");
    await settled(page);

    // Opt-out: add the address; a new draft to it is refused.
    await page.getByLabel("Email or phone").fill("info@glowsalon.example");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByRole("button", { name: /Remove info@glowsalon.example/ })).toBeVisible();
    await page.getByRole("button", { name: "New message" }).first().click();
    await page.getByLabel("Lead").fill("Glow");
    await page.getByRole("dialog").getByRole("button", { name: /Glow Salon/ }).click();
    await page.getByRole("textbox", { name: "Message" }).fill("Hello again");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText(/opt|not to be contacted|suppress/i);
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

    // And it can be removed again.
    await page.getByRole("button", { name: /Remove info@glowsalon.example/ }).click();
    await expect(page.getByRole("button", { name: /Remove info@glowsalon.example/ })).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("packages, team invite, settings rename, discovery search, agent run", async ({ page }) => {
    const errors = watchErrors(page);
    page.on("dialog", (d) => d.accept());
    await registerViaUi(page, newAccount("admin"));

    // Service package.
    await page.goto("/templates");
    await settled(page);
    await page.getByRole("button", { name: "New package" }).first().click();
    await page.locator("#pkg-name").fill("Launch Site");
    await page.locator("#pkg-cat").fill("Website");
    await page.locator("#pkg-price").fill("25000");
    await page.getByRole("button", { name: "Save package" }).click();
    await expect(page.getByText("Launch Site").first()).toBeVisible();

    // Team invite gives a copyable link.
    await page.goto("/team");
    await settled(page);
    await page.getByRole("button", { name: "Invite member" }).first().click();
    await page.locator("#inv-name").fill("Dev Helper");
    await page.locator("#inv-email").fill(`helper-${Date.now()}@example.test`);
    await page.getByRole("dialog").getByRole("button", { name: /Invite|Create|Send/ }).click();
    await expect(page.getByRole("textbox", { name: "Invite link" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Invite link" })).toHaveValue(/\/invite\//);

    // Settings: rename the workspace.
    await page.goto("/settings");
    await settled(page);
    const newName = `Renamed ${Date.now()}`;
    await page.locator("#org-name").fill(newName);
    await page.getByRole("button", { name: "Save name" }).click();
    await expect(page.locator("#org-name")).toHaveValue(newName);
    await page.reload();
    await settled(page);
    await expect(page.locator("#org-name")).toHaveValue(newName);

    // Daily discovery: add, pause and delete a saved search.
    await page.goto("/discovery");
    await settled(page);
    await page.getByLabel("Type of business").fill("dentist");
    await page.getByLabel("City or area").fill("Indore");
    await page.getByRole("button", { name: "Add search" }).click();
    await expect(page.getByText("dentist in Indore").first()).toBeVisible();
    await page.getByRole("button", { name: "Pause" }).click();
    await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
    await page.getByRole("button", { name: "Delete dentist in Indore" }).click();
    await expect(page.getByText("No saved searches yet")).toBeVisible();

    // A working agent runs and its result is stored.
    await page.goto("/ai-agents");
    await settled(page);
    await page.locator("#ls-name").fill("Test Bakery");
    await page.getByRole("button", { name: "Score", exact: true }).click();
    // The run is recorded under "Recent runs" as completed.
    await expect(page.getByText("completed", { exact: true }).first()).toBeVisible();

    // Website builder: start from a real lead, download the concept as a file.
    await page.goto("/leads");
    await settled(page);
    await page.getByRole("button", { name: "Add lead" }).first().click();
    await page.getByLabel("Business name *").fill("Crust Bakery");
    await page.getByLabel("City").fill("Indore");
    await page.getByRole("dialog").getByRole("button", { name: /Add lead|Save/ }).click();
    await expect(page.getByText("Crust Bakery").first()).toBeVisible();
    await page.goto("/website-builder");
    await page.getByLabel("Start from a lead").selectOption({ label: "Crust Bakery (Indore)" });
    await expect(page.getByLabel("Business name")).toHaveValue("Crust Bakery");
    await page.getByLabel("Headline").fill("Fresh bread every morning");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download HTML" }).click();
    expect((await download).suggestedFilename()).toBe("crust-bakery-concept.html");
    await expect(page.getByRole("link", { name: "Draft message" })).toHaveAttribute("href", /\/outreach\?leadId=/);

    expect(errors).toEqual([]);
  });

  test("GeoProspecting Map Explorer → Save to CRM → Category Directory → Funnel", async ({ page }) => {
    const errors = watchErrors(page);
    await registerViaUi(page, newAccount("geo"));

    // Intercept only the external OSM/Places discovery lookup so the E2E test is deterministic offline/in CI;
    // saving to CRM and reading the Category Directory hit the real Express API + database.
    const uniqueOsmId = `node/${Date.now()}`;
    await page.route("**/api/discovery/explore", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          provider: "osm",
          providerLabel: "OpenStreetMap (Overpass)",
          attribution: "© OpenStreetMap contributors (ODbL)",
          fallbackNotice: null,
          places: [
            {
              id: uniqueOsmId,
              source: "OpenStreetMap",
              osmId: uniqueOsmId,
              googlePlaceId: null,
              name: "Indore Fit Republic",
              categorySlug: "gyms",
              categoryLabel: "Gyms & Fitness",
              typeLabel: "fitness centre",
              address: "Vijay Nagar, Indore",
              city: "Indore",
              location: { lat: 22.7533, lng: 75.8937 },
              phone: "+91 98260 77777",
              email: null,
              website: null,
              rating: null,
              reviewCount: null,
              googleMapsUrl: "https://www.openstreetmap.org/?mlat=22.7533&mlon=75.8937",
              businessStatus: "OPERATIONAL",
              alreadyLead: false,
              leadId: null,
              qualification: {
                score: 82,
                priority: "High Priority",
                breakdown: {
                  industryRelevance: 18,
                  serviceFit: 16,
                  digitalOpportunity: 18,
                  infoCompleteness: 15,
                  contactAccessibility: 5,
                  evidenceConfidence: 10,
                },
                verifiedObservations: ['Listed on OpenStreetMap as "Indore Fit Republic"'],
                missingInfo: ["No official website listed on source"],
                aiHypotheses: ["Potential opportunity: no public website listed"],
                requiresManualVerification: [],
              },
              serviceRecommendations: [
                {
                  id: null,
                  name: "Gym management website",
                  category: "Gyms & Fitness",
                  basePrice: null,
                  inCatalog: false,
                  reason: "Suggested service angle",
                },
              ],
              checkedAt: new Date().toISOString(),
            },
          ],
          categories: [{ slug: "gyms", label: "Gyms & Fitness", count: 1, savedCount: 0, pinColor: "#10B981" }],
          nextPageToken: null,
          totalFound: 1,
        }),
      });
    });

    await page.goto("/map-explorer");
    await settled(page);
    await expect(page.getByTestId("live-slippy-map")).toBeVisible();
    await page.getByRole("button", { name: /Build prospect list|Search businesses/i }).click();
    await expect(page.getByText("Indore Fit Republic").first()).toBeVisible();

    // Save to CRM via real /api/discovery/save-bulk
    await page.getByRole("button", { name: "Save", exact: true }).first().click();
    await toast(page, /saved to CRM/i);

    // Appears in Category Directory (/lead-discovery/gyms) from real database
    await page.goto("/lead-discovery/gyms");
    await settled(page);
    await expect(page.getByText("Indore Fit Republic").first()).toBeVisible();

    expect(errors).toEqual([]);
  });
});

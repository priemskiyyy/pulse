import { fileURLToPath } from "node:url";
import { chromium, expect, test as base } from "@playwright/test";
import type { BrowserContext, Page } from "@playwright/test";

// What a real Chromium does when a tab hides, a window goes down, or a page comes back from the cache. No event here is made up.

// Playwright keeps every page visible and focused, and switches the back/forward cache off. A browser that it only
// connects to keeps its own behavior, so here a page really hides. It needs the new headless mode: the old one shows every page.
const PORT = 4493;

type Host = {
  /** The one window of a real profile, where a new page is a new tab. */
  context: BrowserContext;
  setWindow: (page: Page, windowState: "minimized" | "normal") => Promise<void>;
  setLifecycle: (page: Page, state: "frozen" | "active") => Promise<void>;
};

const test = base.extend<{ host: Host }>({
  host: async ({ launchOptions: { executablePath } }, provide) => {
    const browser = await chromium.launch({
      channel: "chromium",
      args: [`--remote-debugging-port=${PORT}`],
      ignoreDefaultArgs: ["--disable-back-forward-cache"],
      ...(executablePath === undefined ? {} : { executablePath }),
    });

    const connection = await chromium.connectOverCDP(
      `http://127.0.0.1:${PORT}`,
      { noDefaults: true },
    );

    const [context] = connection.contexts();

    if (context === undefined) {
      throw new Error("The browser has no window of its own.");
    }

    await provide({
      context,
      setWindow: async (page, windowState) => {
        const session = await context.newCDPSession(page);
        const { windowId } = await session.send("Browser.getWindowForTarget");

        await session.send("Browser.setWindowBounds", {
          windowId,
          bounds: { windowState },
        });
      },
      setLifecycle: async (page, state) => {
        const session = await context.newCDPSession(page);

        await session.send("Page.setWebLifecycleState", { state });
      },
    });

    await connection.close();
    await browser.close();
  },
});

const ORIGIN = "http://127.0.0.1:4490";

const timeline = (page: Page) =>
  page.getByRole("list", { name: "Timeline entries" });

const openLab = async (page: Page) => {
  await page.goto(`${ORIGIN}/?record&staleAfter=0`);
  await expect(page.getByLabel("Phase", { exact: true })).toHaveText(
    "foreground",
  );
};

// The lab shows the newest entry first. What one signal causes comes in one go, so nothing else can be between them.
const readTimeline = async (page: Page) => {
  const entries = await timeline(page).getByRole("listitem").allTextContents();

  return entries.reverse().join("\n");
};

const expectInOrder = (entries: string, parts: string[]) => {
  let from = 0;

  for (const part of parts) {
    const at = entries.indexOf(part, from);

    expect(at, `${part}, in its place in\n${entries}`).not.toBe(-1);
    from = at + part.length;
  }
};

const expectOnePair = async (page: Page) => {
  await expect(timeline(page)).toContainText("Foreground, away about");
  await expect(page.getByLabel("Interaction", { exact: true })).toHaveText(
    "available",
  );

  const entries = await readTimeline(page);

  expect(entries.match(/TransitionBackground/g)).toHaveLength(1);
  expect(entries.match(/TransitionForeground/g)).toHaveLength(1);

  return entries;
};

test("another tab in front is background, and coming back is one foreground", async ({
  host: { context },
}) => {
  const page = await context.newPage();

  await openLab(page);

  const other = await context.newPage();

  await expect(timeline(page)).toContainText("visibility=hidden");
  await page.bringToFront();

  const entries = await expectOnePair(page);

  // The window loses its focus first, so interaction goes before the phase does.
  expectInOrder(entries, [
    "foreground / available -> foreground / unavailable",
    "foreground / unavailable -> background / unavailable",
    "background / unavailable -> foreground",
  ]);
  await other.close();
});

test("a minimized window is background until it is back", async ({
  host: { context, setWindow },
}) => {
  const page = await context.newPage();

  await openLab(page);
  await setWindow(page, "minimized");
  await expect(timeline(page)).toContainText("visibility=hidden");
  await setWindow(page, "normal");
  await expectOnePair(page);
});

test("a page that comes back from the back/forward cache is the same Pulse and one foreground", async ({
  host: { context },
}) => {
  const page = await context.newPage();

  await openLab(page);

  const token = await page.getByLabel("Document token").textContent();

  await page.getByRole("link", { name: "Open the second page" }).click();
  await page.waitForURL("**/second.html");
  // A page out of the cache never loads again, so `goBack()` would wait for ever.
  await page
    .evaluate(() => history.back())
    .catch(() => {
      // The page is gone before it can answer.
    });
  await expect(timeline(page)).toContainText("pageshow persisted=true");

  const entries = await expectOnePair(page);

  expect(await page.getByLabel("Document token").textContent()).toBe(token);
  // The page was frozen in there. Nothing between `pagehide` and `pageshow` may bring it back early.
  expectInOrder(entries, [
    "pagehide persisted=true",
    "TransitionBackground",
    "freeze",
    "resume",
    "pageshow persisted=true",
    "TransitionForeground",
  ]);
});

test("a tab that is frozen in the background and thawed there stays background", async ({
  host: { context, setLifecycle },
}) => {
  const page = await context.newPage();

  await openLab(page);

  const other = await context.newPage();

  await expect(timeline(page)).toContainText("visibility=hidden");
  await setLifecycle(page, "frozen");
  await setLifecycle(page, "active");
  await expect(timeline(page)).toContainText("resume visibility=hidden");
  await expect(timeline(page)).not.toContainText("Foreground, ");
  await page.bringToFront();
  await expectOnePair(page);
  await other.close();
});

const FRAME_PAGE = `<!doctype html><title>frame</title>
<script type="module">
  import { Pulse } from "/pulse/index.js";
  import { browser } from "/pulse/browser.js";

  const frame = document.createElement("iframe");

  frame.src = "/slow.html";
  document.body.append(frame);

  // Still the empty document that every frame starts with.
  const pulse = new Pulse({ adapter: browser({ target: frame.contentWindow }) });

  pulse.start();

  let isLoaded = false;

  const show = () => {
    if (isLoaded) {
      document.title = \`loaded: \${pulse.state.get().phase}\`;
    }
  };

  // The frame gets its pageshow after this.
  frame.addEventListener("load", () => {
    isLoaded = true;
    show();
  });
  pulse.state.subscribe(show);
</script>`;

test("a frame that is observed before it has loaded is foreground once it has", async ({
  host: { context },
}) => {
  const page = await context.newPage();

  await page.route("**/frame.html", (route) =>
    route.fulfill({ contentType: "text/html", body: FRAME_PAGE }),
  );
  await page.route("**/slow.html", async (route) => {
    await new Promise((resolve) => {
      setTimeout(resolve, 300);
    });
    await route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>real</title>",
    });
  });
  await page.route("**/pulse/*", (route) =>
    route.fulfill({
      path: fileURLToPath(
        new URL(
          `../packages/pulse/dist/${new URL(route.request().url()).pathname.split("/").at(-1)}`,
          import.meta.url,
        ),
      ),
    }),
  );
  await page.goto(`${ORIGIN}/frame.html`);
  await expect(page).toHaveTitle("loaded: foreground");
});

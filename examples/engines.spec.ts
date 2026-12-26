import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { ServerResponse } from "node:http";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { expect, test as base } from "@playwright/test";

// What Firefox and WebKit do when a tab hides, a window goes down, or a page comes back from the cache. No event here is made up.

// The Firefox and the WebKit of Playwright are patched to keep every page visible. These are the ones that people have,
// and WebDriver is the way into them. WebKitGTK has the engine of Safari, and not its windows, so it is no Safari.
const DRIVER_PORT = 4494;
const LAB_PORT = 4492;
const DRIVER = `http://127.0.0.1:${DRIVER_PORT}`;
const ORIGIN = `http://127.0.0.1:${LAB_PORT}`;

const { FIREFOX_BINARY } = process.env;

const DRIVERS = {
  firefox: {
    command: "geckodriver",
    args: [`--port=${DRIVER_PORT}`],
    capabilities:
      FIREFOX_BINARY === undefined
        ? {}
        : { "moz:firefoxOptions": { binary: FIREFOX_BINARY } },
  },
  webkit: {
    command: "WebKitWebDriver",
    args: [`--port=${DRIVER_PORT}`],
    capabilities: {},
  },
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const readText = (value: unknown, name: string) => {
  const text = isRecord(value) ? value[name] : undefined;

  if (typeof text !== "string") {
    throw new Error(`The driver answered without ${name}.`);
  }

  return text;
};

const send = async (method: string, command: string, body: object = {}) => {
  const response = await fetch(`${DRIVER}${command}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
  });

  const answer: unknown = await response.json();
  const value = isRecord(answer) ? answer.value : null;

  if (!response.ok) {
    throw new Error(`${method} ${command}: ${readText(value, "message")}`);
  }

  return value;
};

const isDriverUp = () =>
  send("GET", "/status").then(
    () => true,
    () => false,
  );

const callXdotool = promisify(execFile);

/** The keyboard and the windows of the person at the screen. A driver only says which page it talks to, and not every one brings it to the front. */
const askScreen = (...command: string[]) =>
  callXdotool("xdotool", command, { timeout: 10_000 });

const showNextTab = () => askScreen("key", "ctrl+Page_Down");
const showLastTab = () => askScreen("key", "ctrl+Page_Up");

const showWindow = (title: string) =>
  askScreen(
    ...["search", "--sync", "--onlyvisible", "--name", title],
    "windowactivate",
  );

/** What the lab has told the server since `tellChanges`. */
let told: string[] = [];

const findFact = (name: string) => `
  const fact = [...document.querySelectorAll("dt")]
    .find(({ textContent }) => textContent === ${JSON.stringify(name)})
    ?.nextElementSibling;
`;

const createHost = (session: string) => {
  const post = (command: string, body?: object) =>
    send("POST", `/session/${session}${command}`, body);

  const run = (script: string) => post("/execute/sync", { script, args: [] });

  return {
    run,
    goto: (page: string) => post("/url", { url: `${ORIGIN}${page}` }),
    back: () => post("/back"),
    minimize: () => post("/window/minimize"),
    restore: () => post("/window/rect", { width: 1100, height: 800 }),
    getPage: () => send("GET", `/session/${session}/window`),
    openPage: async (type: "tab" | "window") =>
      readText(await post("/window/new", { type }), "handle"),
    talkTo: (handle: unknown) => post("/window", { handle }),
    /** The oldest entry first. What one signal causes comes in one go, so nothing else can be between them. */
    readTimeline: async () =>
      `${await run(`
        return [...document.querySelectorAll("[aria-label='Timeline entries'] li")]
          .map((entry) => entry.textContent)
          .reverse()
          .join("\\n");
      `)}`,
    /** What the lab shows under a label, or nothing while it is still loading. */
    readFact: (name: string) =>
      run(`${findFact(name)} return fact?.textContent ?? null;`),
    /** Lets the lab tell the server each change of a fact. Firefox brings a page to the front as soon as its driver talks to it. */
    tellChanges: async (name: string) => {
      told = [];
      await run(`
        ${findFact(name)}
        new MutationObserver(() => navigator.sendBeacon("/told?" + fact.textContent))
          .observe(fact, { characterData: true, childList: true, subtree: true });
      `);
    },
  };
};

const root = fileURLToPath(new URL("..", import.meta.url));

const CONTENT_TYPES = new Map([
  [".html", "text/html"],
  [".js", "text/javascript"],
  [".css", "text/css"],
]);

const getFile = (pathname: string) => {
  if (pathname === "/frame.html") {
    return "examples/pages/frame.html";
  }

  if (pathname.startsWith("/pulse/")) {
    return `packages/pulse/dist/${path.basename(pathname)}`;
  }

  return `examples/react/dist${pathname === "/" ? "/index.html" : pathname}`;
};

const answerRequest = async (url: string, response: ServerResponse) => {
  const { pathname, search } = new URL(url, ORIGIN);

  const answer = (status: number, type: string, body: string | Buffer) =>
    response.writeHead(status, { "content-type": type }).end(body);

  if (pathname === "/told") {
    told = [...told, search.slice(1)];
    answer(204, "text/plain", "");

    return;
  }

  if (pathname === "/slow.html") {
    await sleep(300);
    answer(200, "text/html", "<!doctype html><title>real</title>");

    return;
  }

  const file = getFile(pathname);
  const type = CONTENT_TYPES.get(path.extname(file)) ?? "text/plain";

  await readFile(path.join(root, file)).then(
    (body) => answer(200, type, body),
    () => answer(404, "text/plain", "There is no such file."),
  );
};

const server = createServer(({ url = "/" }, response) => {
  answerRequest(url, response).catch(() => response.destroy());
});

type Host = ReturnType<typeof createHost>;

const test = base.extend<{ host: Host }, { engine: keyof typeof DRIVERS }>({
  engine: ["firefox", { option: true, scope: "worker" }],
  host: async ({ engine }, provide) => {
    const { command, args, capabilities } = DRIVERS[engine];

    const driver = spawn(command, args, {
      // Without UTF-8 the title of a window in Firefox, which has a dash, cannot be found.
      env: { ...process.env, LC_ALL: "C.UTF-8" },
      stdio: "ignore",
    });

    // Rejects when the driver is not installed.
    await once(driver, "spawn");

    try {
      await expect.poll(isDriverUp, `${command} answers`).toBe(true);

      const session = readText(
        await send("POST", "/session", {
          capabilities: { alwaysMatch: capabilities },
        }),
        "sessionId",
      );

      try {
        await provide(createHost(session));
      } finally {
        await send("DELETE", `/session/${session}`);
      }
    } finally {
      driver.kill();
    }
  },
});

test.beforeAll(() => {
  server.listen(LAB_PORT, "127.0.0.1");
});

test.afterAll(() => {
  server.closeAllConnections();
  server.close();
});

const expectInTimeline = (host: Host, text: string) =>
  expect.poll(host.readTimeline, `the timeline says ${text}`).toContain(text);

const openLab = async (host: Host) => {
  await host.goto("/?record&staleAfter=0");
  await expectInTimeline(host, "-> foreground / available");
};

const expectOnePair = async (host: Host) => {
  await expectInTimeline(host, "TransitionForeground, away about");
  await expectInTimeline(host, "-> foreground / available");

  const entries = await host.readTimeline();

  expect(entries.match(/TransitionBackground/g), entries).toHaveLength(1);
  expect(entries.match(/TransitionForeground/g), entries).toHaveLength(1);
};

test("another tab in front is background, and coming back is one foreground", async ({
  host,
}) => {
  await openLab(host);
  await host.openPage("tab");
  await host.tellChanges("Phase");
  await showNextTab();
  await expect.poll(() => told).toEqual(["background"]);
  await showLastTab();
  await expect.poll(() => told).toEqual(["background", "foreground"]);
  await expectOnePair(host);
});

test("another window in front takes the interaction, and never the phase", async ({
  host,
}) => {
  await openLab(host);

  const lab = await host.getPage();

  await host.tellChanges("Interaction");
  await host.talkTo(await host.openPage("window"));
  await host.goto("/second.html");
  await showWindow("Second page");
  await expect.poll(() => host.run("return document.hasFocus()")).toBe(true);
  await expect.poll(() => told.at(-1)).toBe("unavailable");
  await showWindow("Lifecycle lab");
  await expect.poll(() => told.at(-1)).toBe("available");
  await host.talkTo(lab);
  expect(await host.readTimeline()).not.toContain("Transition");
});

test("a minimized window is background until it is back", async ({ host }) => {
  await openLab(host);
  await host.minimize();
  await expectInTimeline(host, "TransitionBackground");
  await host.restore();
  await expectOnePair(host);
});

test("a page that comes back from the back/forward cache is the same Pulse and one foreground", async ({
  host,
}) => {
  await openLab(host);

  const token = await host.readFact("Document token");

  expect(token).toMatch(/^[\da-f-]{36}$/);
  await host.run("document.querySelector('a[href=\"second.html\"]').click()");
  await expect
    .poll(() => host.run("return document.title"))
    .toContain("Second page");
  await host.back();
  await expectInTimeline(host, "pageshow persisted=true");
  await expectOnePair(host);
  expect(await host.readFact("Document token")).toBe(token);
});

test("a frame that is observed before it has loaded is foreground once it has", async ({
  host,
}) => {
  await host.goto("/frame.html");
  await expect
    .poll(() => host.run("return document.title"))
    .toBe("loaded: foreground");
});

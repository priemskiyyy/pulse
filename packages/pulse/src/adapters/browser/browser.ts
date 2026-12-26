import type { BrowserOptions } from "src/adapters/browser/types/BrowserOptions";
import { sampleDocument } from "src/adapters/browser/utils/sampleDocument";
import type { LifecycleAdapter } from "src/types/LifecycleAdapter";
import { LIFECYCLE_STATES } from "src/utils/constants/states";
import { removeAll, rollBack } from "src/utils/internal/cleanup/removeAll";

/**
 * Observes one document: visibility is the phase and `document.hasFocus()` the
 * interaction, with `pagehide` holding background until `pageshow`. It is
 * unavailable without a live document, such as on a server.
 *
 * @example
 * ```ts
 * const pulse = new Pulse({ adapter: browser() });
 *
 * pulse.start();
 * ```
 */
export const browser = ({ target }: BrowserOptions = {}): LifecycleAdapter => ({
  name: "browser",
  available: () => {
    const targetWindow = target ?? globalThis.window;

    // A server render has no window.
    if (typeof targetWindow !== "object") {
      return false;
    }

    // A detached frame's window has no live document.
    return targetWindow.document?.defaultView === targetWindow;
  },
  observe: (observer) => {
    const targetWindow = target ?? globalThis.window;
    let targetDocument = targetWindow.document;

    let isClosed = false;
    let isLatched = false;
    let generation = 0;
    let removals: (() => void)[] = [];

    const publish = () => {
      if (isClosed) {
        return;
      }

      if (!isLatched && targetWindow.document !== targetDocument) {
        moveToDocument(targetWindow.document);
      }

      generation += 1;

      const sampled = generation;

      // The latch holds background without reading the document, so a restoring callback cannot end it early.
      const { state, errors } = isLatched
        ? { state: LIFECYCLE_STATES.background.unavailable, errors: [] }
        : sampleDocument(targetDocument);

      if (isClosed) {
        return;
      }

      // An event handled while the getters ran has already published newer evidence, so this sample and its errors are dropped.
      if (sampled !== generation) {
        return;
      }

      observer.next(state);

      // The unknown axes are published first, so a report never outlives the evidence it explains.
      for (const error of errors) {
        if (isClosed) {
          return;
        }

        // A listener of the state above can publish newer evidence, which this report would then follow.
        if (sampled !== generation) {
          return;
        }

        observer.error(error);
      }
    };

    // Focus moving between elements reaches the window in its capture phase; only the window's own counts.
    const handleFocusChange = (event: Event) => {
      if (event.target !== targetWindow) {
        return;
      }

      publish();
    };

    const handlePageHide = () => {
      isLatched = true;
      publish();
    };

    const handlePageShow = () => {
      isLatched = false;
      publish();
    };

    const listen = (
      eventTarget: EventTarget,
      type: string,
      handler: (event: Event) => void,
    ) => {
      eventTarget.addEventListener(type, handler, true);
      removals.push(() => eventTarget.removeEventListener(type, handler, true));
    };

    const listenToAll = () => {
      listen(targetDocument, "visibilitychange", publish);
      listen(targetWindow, "focus", handleFocusChange);
      listen(targetWindow, "blur", handleFocusChange);
      listen(targetWindow, "pagehide", handlePageHide);
      listen(targetWindow, "pageshow", handlePageShow);
      listen(targetDocument, "freeze", publish);
      listen(targetDocument, "resume", publish);
      listen(targetDocument, "prerenderingchange", publish);
    };

    // A new frame starts with an empty document, and keeps its window when it loads the real one.
    const moveToDocument = (nextDocument: Document) => {
      const previous = removals;

      removals = [];
      removeAll(previous);
      targetDocument = nextDocument;
      listenToAll();
    };

    try {
      listenToAll();
      publish();
    } catch (error) {
      isClosed = true;
      rollBack(removals, error);
    }

    return () => {
      if (isClosed) {
        return;
      }

      isClosed = true;
      removeAll(removals);
    };
  },
});

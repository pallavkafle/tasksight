import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let store: Map<string, string>;
let blocked: boolean;
const replaceState = vi.fn();
let onHashChange: (() => void) | undefined;

function setAddress(hash: string) {
  vi.stubGlobal("window", {
    location: { hash, pathname: "/join" },
    history: { replaceState },
    addEventListener: (_name: string, fn: () => void) => (onHashChange = fn),
    removeEventListener: () => (onHashChange = undefined),
    sessionStorage: {
      getItem: (key: string) => {
        if (blocked) throw new Error("blocked");
        return store.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        if (blocked) throw new Error("blocked");
        store.set(key, value);
      },
      removeItem: (key: string) => store.delete(key),
    },
  });
}

// A fresh module is what a page reload gives.
async function loadPage(hash = "") {
  vi.resetModules();
  setAddress(hash);
  return import("./invite-link");
}

beforeEach(() => {
  store = new Map();
  blocked = false;
  replaceState.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("invite link", () => {
  it("puts the token after # so it is not sent to servers", async () => {
    const { inviteLink } = await loadPage();
    const url = new URL(inviteLink("https://app.test", "abc_-1"));
    expect(url.pathname + url.search).toBe("/join");
    expect(url.hash).toBe("#abc_-1");
  });

  it("removes the token from the address bar and keeps it after a reload", async () => {
    const page = await loadPage("#token-1");
    page.watchInvite(() => {});
    expect(replaceState).toHaveBeenCalledWith(null, "", "/join");
    expect(page.pendingInvite()).toBe("token-1");

    const reloaded = await loadPage();
    expect(reloaded.pendingInvite()).toBe("token-1");
    expect(reloaded.pathAfterAuth()).toBe("/join");
  });

  it("uses a second link opened in the same tab", async () => {
    const page = await loadPage("#token-1");
    const listener = vi.fn();
    page.watchInvite(listener);
    setAddress("#token-2");
    onHashChange?.();
    expect(page.pendingInvite()).toBe("token-2");
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("goes to the dashboard after the invite is cleared", async () => {
    const page = await loadPage("#token-1");
    page.watchInvite(() => {});
    page.clearInvite();
    expect(page.pathAfterAuth()).toBe("/");
    expect((await loadPage()).pendingInvite()).toBeNull();
  });

  it("still works in the open page when storage is blocked", async () => {
    blocked = true;
    const page = await loadPage("#token-1");
    page.watchInvite(() => {});
    expect(page.pathAfterAuth()).toBe("/join");
  });
});

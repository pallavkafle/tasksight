// The invite token sits after "#", a part of the address that browsers do not send to servers.
// It is moved to this tab's storage, so it leaves the address bar and survives signing in.
const KEY = "tasksight.invite";

let current: string | null = null;
let loaded = false;
const listeners = new Set<() => void>();

function setToken(token: string | null): void {
  current = token;
  loaded = true;
  try {
    if (token) window.sessionStorage.setItem(KEY, token);
    else window.sessionStorage.removeItem(KEY);
  } catch {
    // Storage can be blocked. The invite then lasts until the page is reloaded.
  }
  listeners.forEach((listener) => listener());
}

export function inviteLink(origin: string, token: string): string {
  return `${origin}/join#${token}`;
}

export function pendingInvite(): string | null {
  if (!loaded) {
    loaded = true;
    try {
      current = window.sessionStorage.getItem(KEY);
    } catch {
      current = null;
    }
  }
  return current;
}

export function clearInvite(): void {
  setToken(null);
}

function takeTokenFromAddress(): void {
  const token = window.location.hash.slice(1);
  if (!token) return;
  window.history.replaceState(null, "", window.location.pathname);
  setToken(token);
}

// For useSyncExternalStore on the join page. A second link opened in the same tab only changes the
// part after "#", so the page has to listen for that.
export function watchInvite(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("hashchange", takeTokenFromAddress);
  takeTokenFromAddress();
  return () => {
    listeners.delete(listener);
    window.removeEventListener("hashchange", takeTokenFromAddress);
  };
}

/** Where to go after signing in or registering. */
export function pathAfterAuth(): string {
  return pendingInvite() ? "/join" : "/";
}

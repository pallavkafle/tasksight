import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  fetchApi,
  fetchApiText,
  isSessionOver,
  setAccessToken,
  setAuthFailureHandler,
} from "./api";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  setAccessToken(null);
  setAuthFailureHandler(null);
  vi.unstubAllGlobals();
});

describe("API client", () => {
  it("returns JSON from a successful fetchApi request", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(jsonResponse({ value: "ok" }))),
    );

    await expect(fetchApi<{ value: string }>("/example")).resolves.toEqual({ value: "ok" });
  });

  it("refreshes after a 401 and replays with the new bearer token", async () => {
    setAccessToken("expired-token");
    let requestCount = 0;
    const fetchMock = vi.fn((input: RequestInfo | URL, _init?: RequestInit): Promise<Response> => {
      if (String(input) === "/api/auth/refresh") {
        return Promise.resolve(jsonResponse({ accessToken: "new-token" }));
      }
      requestCount += 1;
      return Promise.resolve(
        requestCount === 1
          ? jsonResponse({ error: { code: "UNAUTHORIZED", message: "Unauthorized" } }, 401)
          : jsonResponse({ value: "replayed" }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchApi<{ value: string }>("/private")).resolves.toEqual({
      value: "replayed",
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const replayInit = fetchMock.mock.calls[2]?.[1];
    expect(new Headers(replayInit?.headers).get("Authorization")).toBe("Bearer new-token");
  });

  it("notifies auth failure once when refresh is rejected", async () => {
    setAccessToken("expired-token");
    const onAuthFailure = vi.fn();
    setAuthFailureHandler(onAuthFailure);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { code: "UNAUTHORIZED", message: "Missing Authorization header" } },
          401,
        ),
      )
      .mockResolvedValueOnce(jsonResponse({}, 401));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchApi("/private")).rejects.toMatchObject({
      name: "ApiError",
      message: "Missing Authorization header",
    });
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
  });

  it("throws a network ApiError without notifying auth failure when refresh is unreachable", async () => {
    setAccessToken("expired-token");
    const onAuthFailure = vi.fn();
    setAuthFailureHandler(onAuthFailure);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ error: { code: "UNAUTHORIZED", message: "Unauthorized" } }, 401),
      )
      .mockRejectedValueOnce(new Error("network down"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchApi("/private")).rejects.toMatchObject({
      name: "ApiError",
      code: "NETWORK",
    });
    expect(onAuthFailure).not.toHaveBeenCalled();
  });

  it("shares one refresh request between concurrent 401 responses", async () => {
    setAccessToken("expired-token");
    let resolveRefresh!: (response: Response) => void;
    const refreshResponse = new Promise<Response>((resolve) => {
      resolveRefresh = resolve;
    });
    const attempts = new Map<string, number>();
    const fetchMock = vi.fn((input: RequestInfo | URL): Promise<Response> => {
      const url = String(input);
      if (url === "/api/auth/refresh") return refreshResponse;

      const attempt = attempts.get(url) ?? 0;
      attempts.set(url, attempt + 1);
      return Promise.resolve(
        attempt === 0
          ? jsonResponse({ error: { code: "UNAUTHORIZED", message: "Unauthorized" } }, 401)
          : jsonResponse({ value: url }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const first = fetchApi<{ value: string }>("/first");
    const second = fetchApi<{ value: string }>("/second");
    await vi.waitFor(() => {
      expect(
        fetchMock.mock.calls.filter(([input]) => String(input) === "/api/auth/refresh"),
      ).toHaveLength(1);
    });

    resolveRefresh(jsonResponse({ accessToken: "new-token" }));
    await expect(Promise.all([first, second])).resolves.toEqual([
      { value: "/api/first" },
      { value: "/api/second" },
    ]);
  });

  it("returns text and headers from fetchApiText with bearer authorization", async () => {
    setAccessToken("current-token");
    const fetchMock = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
      Promise.resolve(
        new Response("answer", {
          headers: { "Content-Type": "text/plain", "X-Ask-From-Sample": "true" },
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await fetchApiText("/ai/ask", {
      method: "POST",
      body: JSON.stringify({ question: "hello" }),
    });

    expect(response.text).toBe("answer");
    expect(response.headers.get("X-Ask-From-Sample")).toBe("true");
    const requestInit = fetchMock.mock.calls[0]?.[1];
    expect(new Headers(requestInit?.headers).get("Authorization")).toBe("Bearer current-token");
  });

  it("throws an ApiError with the server message for a JSON text-request error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          jsonResponse({ error: { code: "BAD_REQUEST", message: "Question is required" } }, 400),
        ),
      ),
    );

    const request = fetchApiText("/ai/ask", { method: "POST" });
    await expect(request).rejects.toBeInstanceOf(ApiError);
    await expect(request).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Question is required",
    });
  });
});

describe("isSessionOver", () => {
  // The first answer is for /auth/me, the second for the refresh that follows a 401.
  async function errorFrom(meStatus: number, refreshStatus = 200): Promise<unknown> {
    const code = meStatus === 401 ? "UNAUTHORIZED" : meStatus === 429 ? "RATE_LIMITED" : "INTERNAL";
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ error: { code, message: "x" } }, meStatus))
        .mockResolvedValueOnce(jsonResponse({}, refreshStatus)),
    );
    return fetchApi("/auth/me").catch((err: unknown) => err);
  }

  it("is true when the server rejects both the access token and the refresh cookie", async () => {
    expect(isSessionOver(await errorFrom(401, 401))).toBe(true);
  });

  it.each([
    [500, 200],
    [429, 200],
    [401, 500],
    [401, 429],
    [401, 403],
  ])("is false for status %i followed by refresh status %i", async (me, refresh) => {
    const onAuthFailure = vi.fn();
    setAuthFailureHandler(onAuthFailure);
    expect(isSessionOver(await errorFrom(me, refresh))).toBe(false);
    expect(onAuthFailure).not.toHaveBeenCalled();
  });

  it("is false for an unexpected error", () => {
    expect(isSessionOver(new Error("boom"))).toBe(false);
  });
});

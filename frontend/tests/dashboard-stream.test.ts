import { afterEach, describe, expect, it, vi } from "vitest";

import { GET as getLive } from "@/app/dashboard/live/route";
import { POST as postTicket } from "@/app/dashboard/stream-ticket/route";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("stream ticket endpoint", () => {
  it("requests a ticket for the chosen camera from the backend", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://api.test");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ ticket: "abc", expires_in: 60 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await postTicket(
      new Request("http://localhost:3000/dashboard/stream-ticket?camera=CAM-02", { method: "POST" }),
    );

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("http://api.test/api/v1/cameras/CAM-02/ticket");
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("POST");
    expect(await response.json()).toEqual({ ticket: "abc", expires_in: 60 });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("rejects a request without a camera", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await postTicket(
      new Request("http://localhost:3000/dashboard/stream-ticket", { method: "POST" }),
    );

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("propagates session expiry from the backend", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 401 })));

    const response = await postTicket(
      new Request("http://localhost:3000/dashboard/stream-ticket?camera=CAM-01", { method: "POST" }),
    );

    expect(response.status).toBe(401);
  });
});

describe("live status endpoint", () => {
  const url = "http://localhost:3000/dashboard/live?camera=CAM-01";

  it("returns only whether the worker is stale", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      camera_id: "CAM-01", people_count: 3, is_stale: false,
    })));

    expect(await (await getLive(new Request(url))).json()).toEqual({ is_stale: false });
  });

  it("treats a camera without live data as stale", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ detail: "no_live_data" }, { status: 404 })));

    expect(await (await getLive(new Request(url))).json()).toEqual({ is_stale: true });
  });
});

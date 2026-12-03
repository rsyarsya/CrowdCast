import { afterEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/dashboard/trend/route";

const url = "http://localhost:3000/dashboard/trend";
const end = "2026-09-23T03:02:00.000Z";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("density history endpoint", () => {
  it("validates the range before requesting history", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await GET(new Request(`${url}?hours=48&end=${end}`));

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("passes the requested period to the existing monitoring API", async () => {
    vi.stubEnv("NEXT_PUBLIC_MONITORING_SOURCE", "api");
    vi.stubEnv("NEXT_PUBLIC_DEFAULT_CAMERA_ID", "CAM-QA");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      points: [{ bucket_start: "2026-09-23T03:00:00.000Z", avg_count: 12.5, max_count: 37 }],
    }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await GET(new Request(`${url}?hours=1&end=${end}`));

    const upstream = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(upstream.pathname).toBe("/api/v1/cameras/CAM-QA/monitoring/summary");
    expect(upstream.searchParams.get("start")).toBe("2026-09-23T02:02:00.000Z");
    expect(upstream.searchParams.get("end")).toBe("2026-09-23T03:02:00.001Z");
    expect(upstream.searchParams.get("bucket")).toBe("5m");
    expect(await response.json()).toEqual([
      { timestamp: "2026-09-23T03:00:00.000Z", count: 12.5, peak: 37 },
    ]);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("reads history for the camera chosen on the dashboard", async () => {
    vi.stubEnv("NEXT_PUBLIC_MONITORING_SOURCE", "api");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ points: [] }));
    vi.stubGlobal("fetch", fetchMock);

    await GET(new Request(`${url}?camera=CAM-02&hours=1&end=${end}`));

    const upstream = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(upstream.pathname).toBe("/api/v1/cameras/CAM-02/monitoring/summary");
  });

  it("returns the full 24-hour range with no samples when history is empty", async () => {
    vi.stubEnv("NEXT_PUBLIC_MONITORING_SOURCE", "api");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ points: [] }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await GET(new Request(`${url}?hours=24&end=${end}`));

    const upstream = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(upstream.searchParams.get("start")).toBe("2026-09-22T03:02:00.000Z");
    expect(upstream.searchParams.get("bucket")).toBe("15m");
    expect(await response.json()).toEqual([]);
  });

  it("propagates session expiry from the backend", async () => {
    vi.stubEnv("NEXT_PUBLIC_MONITORING_SOURCE", "api");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 401 })));

    expect((await GET(new Request(`${url}?hours=24&end=${end}`))).status).toBe(401);
  });
});

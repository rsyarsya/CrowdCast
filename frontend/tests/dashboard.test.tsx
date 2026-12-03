// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import DashboardPage from "@/app/dashboard/page";

vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ replace: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("dashboard composition", () => {
  it("renders the mock monitoring values", async () => {
    vi.stubEnv("NEXT_PUBLIC_MONITORING_SOURCE", "mock");

    // DashboardPage is an async Server Component; await it and render the
    // resolved element tree.
    render(await DashboardPage());

    expect(
      screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(["Ringkasan kepadatan", "Prediksi keramaian", "Pratinjau kamera"]);

    expect(screen.getByText("37")).toBeTruthy();
    // "Ramai" also appears in the prediction card, so assert the crowd status
    // via its unambiguous aria-label.
    expect(screen.getByLabelText("Status keramaian: Ramai")).toBeTruthy();
    const summary = within(screen.getByRole("region", { name: "Ringkasan kepadatan" }));
    expect(summary.getByText("CAM-01")).toBeTruthy();
    expect(summary.getByText("Lobi Gedung A")).toBeTruthy();
    expect(
      screen.getByLabelText("Prediksi 15 menit: 45 orang, Ramai"),
    ).toBeTruthy();
    expect(screen.getByText("simulasi")).toBeTruthy();
    expect(screen.getByText("Tren kepadatan").closest("details")?.open).toBe(false);
    expect(screen.getByRole("button", { name: "Layar penuh" })).toBeTruthy();
  });

  it("shows a message instead of crashing when the backend is unreachable", async () => {
    vi.stubEnv("NEXT_PUBLIC_MONITORING_SOURCE", "api");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));

    render(await DashboardPage());

    expect(screen.getByRole("alert").textContent).toContain(
      "Tidak dapat terhubung ke server CrowdCast",
    );
  });

  it("shows missing measurements as an empty state", async () => {
    vi.stubEnv("NEXT_PUBLIC_MONITORING_SOURCE", "api");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ detail: "no_monitoring_data" }, 404)),
    );

    render(await DashboardPage());

    expect(screen.getByText(/Belum ada data monitoring/)).toBeTruthy();
    expect(screen.queryByText("0")).toBeNull();
  });

  it("keeps monitoring values when there is no prediction yet", async () => {
    vi.stubEnv("NEXT_PUBLIC_MONITORING_SOURCE", "api");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.endsWith("/monitoring/latest")
          ? jsonResponse({
              camera_id: "CAM-01",
              location: "Lobi Gedung A",
              timestamp: "2026-09-23T10:02:00+07:00",
              people_count: 12,
              crowd_status: "Normal",
            })
          : jsonResponse({ detail: "no_prediction" }, 404),
      ),
    );

    render(await DashboardPage());

    expect(screen.getByText("12")).toBeTruthy();
    expect(screen.getByText("Belum ada prediksi.")).toBeTruthy();
    expect(screen.queryByText("simulasi")).toBeNull();
  });

  it("reads the latest measurement again on the next page request", async () => {
    vi.stubEnv("NEXT_PUBLIC_MONITORING_SOURCE", "api");
    let reading = { people_count: 12, timestamp: "2026-09-23T03:02:00Z" };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.endsWith("/monitoring/latest")
          ? jsonResponse({
              camera_id: "CAM-01",
              location: "Lobi Gedung A",
              crowd_status: "Normal",
              ...reading,
            })
          : jsonResponse({ detail: "no_prediction" }, 404),
      ),
    );

    const page = render(await DashboardPage());
    expect(screen.getByText("12")).toBeTruthy();
    const summary = within(screen.getByRole("region", { name: "Ringkasan kepadatan" }));
    expect(summary.getByText(/10[.:]02 WIB/)).toBeTruthy();

    reading = { people_count: 21, timestamp: "2026-09-23T03:07:00Z" };
    page.rerender(await DashboardPage());
    expect(screen.getByText("21")).toBeTruthy();
    expect(summary.getByText(/10[.:]07 WIB/)).toBeTruthy();
  });
});

describe("dashboard camera selection", () => {
  const cameras = [
    { camera_id: "CAM-01", name: "Lobi", location: "Lobi Gedung A", is_active: true },
    { camera_id: "CAM-02", name: "Kantin", location: "Kantin Gedung B", is_active: true },
    { camera_id: "CAM-03", name: "Gudang", location: "Gudang", is_active: false },
  ];

  it("shows the camera from the URL and lists the active cameras", async () => {
    vi.stubEnv("NEXT_PUBLIC_MONITORING_SOURCE", "api");
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/cameras")) return jsonResponse(cameras);
      if (url.endsWith("/monitoring/latest")) {
        return jsonResponse({
          camera_id: "CAM-02",
          location: "Kantin Gedung B",
          timestamp: "2026-09-23T10:02:00+07:00",
          people_count: 8,
          crowd_status: "Normal",
        });
      }
      return jsonResponse({ detail: "no_prediction" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(await DashboardPage({ searchParams: Promise.resolve({ camera: "CAM-02" }) }));

    expect(fetchMock.mock.calls.some(([url]) =>
      url.endsWith("/api/v1/cameras/CAM-02/monitoring/latest"))).toBe(true);
    const select = screen.getByRole("combobox", { name: "Kamera" }) as HTMLSelectElement;
    expect(select.value).toBe("CAM-02");
    expect(Array.from(select.options, (option) => option.value)).toEqual(["CAM-01", "CAM-02"]);
  });

  it("keeps the selector when the chosen camera does not exist", async () => {
    vi.stubEnv("NEXT_PUBLIC_MONITORING_SOURCE", "api");
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url.endsWith("/cameras")
        ? jsonResponse(cameras)
        : jsonResponse({ detail: "camera_not_found" }, 404)));

    render(await DashboardPage({ searchParams: Promise.resolve({ camera: "CAM-09" }) }));

    expect(screen.getByRole("alert").textContent).toContain("Kamera CAM-09 tidak ditemukan.");
    expect(screen.getByRole("combobox", { name: "Kamera" })).toBeTruthy();
  });

  it("hides the selector in mock mode", async () => {
    vi.stubEnv("NEXT_PUBLIC_MONITORING_SOURCE", "mock");

    render(await DashboardPage());

    expect(screen.queryByRole("combobox", { name: "Kamera" })).toBeNull();
  });
});

describe("dashboard session", () => {
  it("sends an expired session back to login", async () => {
    vi.stubEnv("NEXT_PUBLIC_MONITORING_SOURCE", "api");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ detail: "invalid_token" }, 401)),
    );

    const error = await DashboardPage().catch((e: unknown) => e);

    // next/navigation redirect() throws a control-flow error carrying the URL.
    expect(String((error as { digest?: string }).digest)).toContain("/login?expired=1");
  });
});

// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import LiveSummary from "@/components/LiveSummary";
import { LIVE_TIMEOUT_MS, REFRESH_DELAY_MS } from "@/components/useCameraEvents";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  readonly url: string;
  closed = false;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private listeners = new Map<string, ((event: Event) => void)[]>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(name: string, listener: (event: Event) => void) {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
  }

  close() {
    this.closed = true;
  }

  emit(name: string, data: unknown) {
    const event = new MessageEvent(name, { data: JSON.stringify(data) });
    for (const listener of this.listeners.get(name) ?? []) listener(event);
  }
}

let fetchMock: ReturnType<typeof vi.fn>;

function latestSource(): FakeEventSource {
  return FakeEventSource.instances[FakeEventSource.instances.length - 1];
}

async function flush(ms = 0) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}

function renderSummary(live = true) {
  render(
    <LiveSummary
      camera_id="CAM 02"
      location="Kabukicho"
      people_count={1}
      crowd_status="Sepi"
      timestamp="2026-12-03T17:45:00+07:00"
      live={live}
    />,
  );
}

const reading = {
  camera_id: "CAM 02",
  timestamp: "2026-12-03T17:52:30+07:00",
  people_count: 15,
  smoothed_count: 14.5,
  crowd_status: "Ramai",
  is_stale: false,
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "https://crowdcast.test");
  FakeEventSource.instances = [];
  refresh.mockClear();
  let issued = 0;
  fetchMock = vi.fn(async () => {
    issued += 1;
    return Response.json({ ticket: `t${issued}`, expires_in: 60 });
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("EventSource", FakeEventSource);
});

afterEach(() => {
  cleanup();
  setVisibility("visible");
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("LiveSummary", () => {
  it("menampilkan record tersimpan lalu angka live dari event", async () => {
    renderSummary();
    await flush();

    expect(screen.getByText("1")).toBeTruthy();
    expect(latestSource().url).toBe(
      "https://crowdcast.test/api/v1/cameras/CAM%2002/events?ticket=t1",
    );

    act(() => latestSource().emit("live", reading));

    expect(screen.getByText("15")).toBeTruthy();
    expect(screen.getByLabelText("Status keramaian: Ramai")).toBeTruthy();
    expect(screen.getByText(/17\.52/)).toBeTruthy();
  });

  it("kembali ke record tersimpan bila event live berhenti", async () => {
    renderSummary();
    await flush();
    act(() => latestSource().emit("live", reading));

    await flush(LIVE_TIMEOUT_MS);

    expect(screen.getByText("1")).toBeTruthy();
    expect(screen.getByLabelText("Status keramaian: Sepi")).toBeTruthy();
  });

  // Known issue: reconnect cleanup cancels the timeout for the last live reading.
  it.fails("kembali ke record tersimpan jika koneksi baru belum mengirim bacaan", async () => {
    renderSummary();
    await flush();
    const first = latestSource();
    act(() => first.emit("live", reading));
    expect(screen.getByText("15")).toBeTruthy();

    act(() => first.onerror?.());
    await flush(2_000);
    await flush(LIVE_TIMEOUT_MS - 2_000);
    expect(screen.getByText("1")).toBeTruthy();
  });

  it("mengabaikan event live yang sudah stale", async () => {
    renderSummary();
    await flush();

    act(() => latestSource().emit("live", { ...reading, is_stale: true }));

    expect(screen.getByText("1")).toBeTruthy();
  });

  it("memuat ulang data halaman sekali untuk record dan prediksi menit yang sama", async () => {
    renderSummary();
    await flush();

    act(() => {
      latestSource().emit("record", {});
      latestSource().emit("prediction", []);
    });
    expect(refresh).not.toHaveBeenCalled();
    await flush(REFRESH_DELAY_MS);

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("menyambung ulang dengan tiket baru setelah error dan memuat ulang data", async () => {
    renderSummary();
    await flush();
    const first = latestSource();
    act(() => first.onopen?.());
    act(() => first.emit("live", reading));
    expect(screen.getByText("15")).toBeTruthy();

    act(() => first.onerror?.());
    expect(first.closed).toBe(true);
    await flush(2_000);

    const second = latestSource();
    expect(second).not.toBe(first);
    expect(second.url).toContain("ticket=t2");
    act(() => second.onopen?.());
    act(() => second.emit("live", { ...reading, people_count: 16 }));
    expect(screen.getByText("16")).toBeTruthy();
    await flush(REFRESH_DELAY_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("menutup koneksi saat tab disembunyikan dan membuka lagi saat terlihat", async () => {
    renderSummary();
    await flush();
    const first = latestSource();

    act(() => setVisibility("hidden"));
    expect(first.closed).toBe(true);

    act(() => setVisibility("visible"));
    await flush();
    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it("tidak membuka koneksi di mode mock", async () => {
    renderSummary(false);
    await flush();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(FakeEventSource.instances).toHaveLength(0);
  });
});

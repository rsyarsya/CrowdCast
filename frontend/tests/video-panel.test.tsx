// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import VideoPanel from "@/components/VideoPanel";

interface Backend {
  ticketStatus: number;
  isStale: boolean;
}

let backend: Backend;
let fetchMock: ReturnType<typeof vi.fn>;

function ticketCalls(): number {
  return fetchMock.mock.calls.filter(([url]) => String(url).startsWith("/dashboard/stream-ticket"))
    .length;
}

async function flush(ms = 0) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

function frame(): HTMLImageElement {
  return screen.getByAltText("Siaran langsung Lobi Gedung A") as HTMLImageElement;
}

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://api.test");
  backend = { ticketStatus: 200, isStale: false };
  let issued = 0;
  fetchMock = vi.fn(async (url: string) => {
    if (url.startsWith("/dashboard/stream-ticket")) {
      issued += 1;
      return backend.ticketStatus === 200
        ? Response.json({ ticket: `t${issued}`, expires_in: 60 })
        : Response.json({ error: "x" }, { status: backend.ticketStatus });
    }
    return Response.json({ is_stale: backend.isStale });
  });
  vi.stubGlobal("fetch", fetchMock);
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});

afterEach(() => {
  cleanup();
  setVisibility("visible");
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function renderPanel() {
  render(<VideoPanel cameraId="CAM 01" location="Lobi Gedung A" stream />);
}

describe("VideoPanel live stream", () => {
  it("opens the stream with a fresh ticket and marks it live on the first frame", async () => {
    renderPanel();
    expect(screen.getByText("Menghubungkan ke kamera…")).toBeTruthy();
    await flush();

    expect(frame().getAttribute("src")).toBe(
      "http://api.test/api/v1/cameras/CAM%2001/stream?ticket=t1",
    );
    fireEvent.load(frame());
    expect(screen.getByText("LIVE")).toBeTruthy();
    expect(screen.queryByText("Menghubungkan ke kamera…")).toBeNull();
  });

  it("reconnects with a new ticket after the stream fails", async () => {
    renderPanel();
    await flush();
    fireEvent.error(frame());

    expect(screen.getByText("Koneksi terputus. Menghubungkan ulang…")).toBeTruthy();
    expect(frame().hasAttribute("src")).toBe(false);
    await flush(1_999);
    expect(ticketCalls()).toBe(1);
    await flush(1);
    expect(ticketCalls()).toBe(2);
    expect(frame().getAttribute("src")).toContain("ticket=t2");
  });

  it("reports an unavailable stream after repeated failures and retries on request", async () => {
    backend.ticketStatus = 502;
    renderPanel();
    await flush();
    for (const delay of [2_000, 4_000, 8_000, 16_000]) await flush(delay);

    expect(screen.getByText(/Siaran belum tersedia/)).toBeTruthy();
    backend.ticketStatus = 200;
    fireEvent.click(screen.getByRole("button", { name: "Coba lagi" }));
    await flush();
    fireEvent.load(frame());
    expect(screen.getByText("LIVE")).toBeTruthy();
  });

  it("asks the user to log in again when the session expired", async () => {
    backend.ticketStatus = 401;
    renderPanel();
    await flush();

    expect(screen.getByText("Sesi berakhir.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Masuk kembali" }).getAttribute("href"))
      .toBe("/login?expired=1");
    await flush(30_000);
    expect(ticketCalls()).toBe(1);
  });

  it("labels an old frame as offline when the worker stops sending", async () => {
    backend.isStale = true;
    renderPanel();
    await flush();
    fireEvent.load(frame());

    expect(screen.getByText("OFFLINE")).toBeTruthy();
    expect(screen.queryByText("LIVE")).toBeNull();
  });

  it("moves the single video into the fullscreen dialog", async () => {
    renderPanel();
    await flush();
    fireEvent.load(frame());
    fireEvent.click(screen.getByRole("button", { name: "Layar penuh" }));

    expect(document.querySelectorAll("img")).toHaveLength(1);
    expect(frame().closest("dialog")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Pratinjau kamera" }))
      .getByText("Ditampilkan di layar penuh")).toBeTruthy();
    expect(ticketCalls()).toBe(1);

    fireEvent.click(screen.getByRole("button", { name: "Keluar dari layar penuh" }));
    expect(frame().closest("dialog")).toBeNull();
    expect(ticketCalls()).toBe(1);
  });

  it("closes the stream while the page is hidden", async () => {
    renderPanel();
    await flush();
    fireEvent.load(frame());

    act(() => setVisibility("hidden"));
    expect(frame().hasAttribute("src")).toBe(false);
    act(() => setVisibility("visible"));
    await flush();
    expect(ticketCalls()).toBe(2);
    expect(frame().getAttribute("src")).toContain("ticket=t2");
  });
});

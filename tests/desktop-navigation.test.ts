import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

const { guardNavigation } = createRequire(import.meta.url)("../electron/navigation.cjs") as {
  guardNavigation: (webContents: unknown, gatewayUrl: string, openExternal: (url: string) => void) => void;
};

function setup() {
  const handlers: Record<string, (event: { preventDefault: () => void }, url: string) => void> = {};
  let onOpen: (details: { url: string }) => { action: string } = () => ({ action: "allow" });
  const openExternal = vi.fn();
  guardNavigation(
    {
      setWindowOpenHandler: (fn: typeof onOpen) => (onOpen = fn),
      on: (name: string, fn: (typeof handlers)[string]) => (handlers[name] = fn),
    },
    "http://127.0.0.1:4100",
    openExternal,
  );
  const navigate = (name: string, url: string) => {
    const preventDefault = vi.fn();
    handlers[name]({ preventDefault }, url);
    return preventDefault.mock.calls.length > 0;
  };
  return { open: (url: string) => onOpen({ url }).action, navigate, openExternal };
}

describe("desktop window navigation", () => {
  it("opens web links in the browser, never in an app window", () => {
    const t = setup();
    expect(t.open("https://github.com/Istiak-ahamed/CinnabarGate")).toBe("deny");
    expect(t.openExternal).toHaveBeenCalledWith("https://github.com/Istiak-ahamed/CinnabarGate");
  });

  it.each(["file:///etc/passwd", "ms-settings:privacy", "javascript:alert(1)", "not a url"])("does not open %s anywhere", (url) => {
    const t = setup();
    expect(t.open(url)).toBe("deny");
    expect(t.navigate("will-navigate", url)).toBe(true);
    expect(t.openExternal).not.toHaveBeenCalled();
  });

  it.each(["will-navigate", "will-redirect"])("%s stays on the gateway", (name) => {
    const t = setup();
    expect(t.navigate(name, "http://127.0.0.1:4100/keys")).toBe(false);
    for (const url of ["https://evil.example/", "http://127.0.0.1.evil.example:4100/", "http://127.0.0.1:5000/"]) {
      expect(t.navigate(name, url), url).toBe(true);
    }
    expect(t.openExternal).toHaveBeenCalledTimes(3);
  });
});

import { describe, expect, it } from "vitest";
import { toRendererApiOrigin } from "../../../packages/desktop/src/apiOrigin";

describe("toRendererApiOrigin", () => {
  it("rewrites unspecified bind addresses to loopback", () => {
    expect(toRendererApiOrigin("http://0.0.0.0:7575")).toBe("http://127.0.0.1:7575");
    expect(toRendererApiOrigin("http://0.0.0.0:7575/")).toBe("http://127.0.0.1:7575");
    expect(toRendererApiOrigin("http://[::]:7575")).toBe("http://127.0.0.1:7575");
  });

  it("leaves loopback and remote leader origins unchanged", () => {
    expect(toRendererApiOrigin("http://127.0.0.1:7575")).toBe("http://127.0.0.1:7575");
    expect(toRendererApiOrigin("http://localhost:7575")).toBe("http://localhost:7575");
    expect(toRendererApiOrigin("http://192.168.1.8:7575")).toBe("http://192.168.1.8:7575");
  });
});

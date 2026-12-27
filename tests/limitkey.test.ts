import { describe, it, expect } from "vitest";
// @ts-expect-error plain .mjs without types
import { limitKey } from "../netlify/functions/lib/limitkey.mjs";

describe("one connection, one counter", () => {
  it("counts every address in an IPv6 connection's block as the same one", () => {
    const home = "2001:db8:1:2::";
    for (const a of ["2001:db8:1:2::1", "2001:db8:1:2:aaaa:bbbb:cccc:dddd", "2001:0DB8:0001:0002:0:0:0:9", "2001:db8:1:2:3::", "2001:db8:1:2::192.0.2.1", "2001:db8:1:2::1%en0"])
      expect(limitKey(a), a).toBe(home);
  });
  it("keeps different connections apart", () => {
    expect(limitKey("2001:db8:1:3::1")).toBe("2001:db8:1:3::");
    expect(limitKey("2001:db8::1")).toBe("2001:db8:0:0::");
    expect(limitKey("::1")).toBe("0:0:0:0::");
    expect(limitKey("198.51.100.1")).not.toBe(limitKey("198.51.100.2"));
  });
  it("reads IPv4 the same however it is written", () => {
    for (const a of ["198.51.100.7", "::ffff:198.51.100.7", "::ffff:c633:6407"]) expect(limitKey(a), a).toBe("198.51.100.7");
  });
  it("never breaks on something that isn't an address", () => {
    expect(limitKey("unknown")).toBe("unknown");
    expect(limitKey("../x y")).toBe(".._x_y");
    expect(limitKey(undefined)).toBe("");
  });
});

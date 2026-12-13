// The storage key for "how many times has this connection tried": used by the
// dashboard PIN lockout and the hourly limits on the public forms.
//
// An IPv6 home or phone connection is given a whole block of addresses (a /64)
// and can switch between them at will, so the block counts as one. IPv4 stays
// one address, however it is written.
import { isIPv4, isIPv6 } from "node:net";

export function limitKey(ip) {
  const s = String(ip ?? "").trim().toLowerCase().split("%")[0];
  if (!isIPv6(s)) return isIPv4(s) ? s : s.replace(/[^a-z0-9.:]/g, "_");

  // The URL parser writes every spelling of an address the same way, in hex groups.
  const [head, tail] = new URL(`http://[${s}]`).hostname.slice(1, -1).split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];

  // ::ffff:203.0.113.9 is an IPv4 address in IPv6 clothing.
  if (groups.slice(0, 5).every((g) => g === "0") && groups[5] === "ffff") {
    return groups.slice(6).flatMap((g) => [parseInt(g, 16) >> 8, parseInt(g, 16) & 255]).join(".");
  }
  return `${groups.slice(0, 4).join(":")}::`;
}

import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { lalamoveSignature, toE164 } from "@/lib/delivery";
import { chunkText, extractMessengerEvents, verifyMessengerSignature } from "@/lib/messenger";
import { verifyPaymongoSignature } from "@/lib/payments";

describe("PayMongo webhook signature", () => {
  const secret = "whsk_test";
  const body = '{"data":{"id":"evt_1"}}';
  const t = 1_800_000_000;
  const sig = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  it("accepts a valid test or live signature", () => {
    expect(verifyPaymongoSignature(body, `t=${t},te=${sig},li=`, secret, t)).toBe(true);
    expect(verifyPaymongoSignature(body, `t=${t},te=,li=${sig}`, secret, t)).toBe(true);
  });
  it("rejects tampering, wrong secrets and old timestamps", () => {
    expect(verifyPaymongoSignature(body + " ", `t=${t},te=${sig}`, secret, t)).toBe(false);
    expect(verifyPaymongoSignature(body, `t=${t},te=${sig}`, "other", t)).toBe(false);
    expect(verifyPaymongoSignature(body, `t=${t},te=${sig}`, secret, t + 3600)).toBe(false);
    expect(verifyPaymongoSignature(body, null, secret, t)).toBe(false);
  });
});

describe("Messenger", () => {
  it("verifies X-Hub-Signature-256", () => {
    const body = '{"object":"page"}';
    const sig = "sha256=" + createHmac("sha256", "appsecret").update(body).digest("hex");
    expect(verifyMessengerSignature(body, sig, "appsecret")).toBe(true);
    expect(verifyMessengerSignature(body, sig, "wrong")).toBe(false);
    expect(verifyMessengerSignature(body, null, "appsecret")).toBe(false);
  });
  it("extracts text messages and skips echoes", () => {
    const events = extractMessengerEvents({
      object: "page",
      entry: [
        {
          messaging: [
            { sender: { id: "123" }, message: { mid: "m1", text: "2 adobo" } },
            { sender: { id: "999" }, message: { mid: "m2", text: "echo", is_echo: true } },
            { sender: { id: "123" }, read: { watermark: 1 } },
            { sender: { id: "123" }, postback: { payload: "menu", title: "Menu" }, timestamp: 5 },
          ],
        },
      ],
    });
    expect(events).toEqual([
      { psid: "123", text: "2 adobo", mid: "m1" },
      { psid: "123", text: "menu", mid: "123:5" },
    ]);
    expect(extractMessengerEvents({ object: "instagram" })).toEqual([]);
  });
  it("splits long replies under the 2000-character limit", () => {
    const long = Array.from({ length: 300 }, (_, i) => `line ${i} with some text`).join("\n");
    const parts = chunkText(long);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= 2000)).toBe(true);
    expect(parts.join("\n")).toBe(long);
  });
});

describe("Lalamove", () => {
  it("signs requests the way the v3 API expects", () => {
    const expected = createHmac("sha256", "sec").update("1700000000000\r\nPOST\r\n/v3/quotations\r\n\r\n{}").digest("hex");
    expect(lalamoveSignature("sec", "1700000000000", "POST", "/v3/quotations", "{}")).toBe(expected);
  });
  it("formats Philippine numbers as E.164", () => {
    expect(toE164("0917 123 4567")).toBe("+639171234567");
    expect(toE164("639171234567")).toBe("+639171234567");
    expect(toE164("+639171234567")).toBe("+639171234567");
  });
});

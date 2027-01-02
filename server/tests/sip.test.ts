import { describe, expect, it, vi } from "vitest";
import { SipClient, SIPDispatchRuleInfo, SIPInboundTrunkInfo } from "livekit-server-sdk";
import { parseDispatch, parsePhoneDispatch, sipAgentName } from "../src/voice/livekitDispatch.js";
import { ensureRoute } from "../src/voice/sipRoute.js";

const route = { businessId: "clinic", extension: "1001", trunkId: "ST_test" };
const metadata = JSON.stringify(route);

describe("SIP routing", () => {
  it("keeps phone and browser dispatches separate and checks the exact extension", () => {
    const roomName = "phone-1001-_0123_random";
    expect(parsePhoneDispatch(roomName, metadata)).toEqual({ ...route, roomName });
    expect(parseDispatch(roomName, metadata)).toBeNull();
    expect(parsePhoneDispatch("phone-10010-test", metadata)).toBeNull();
    expect(parsePhoneDispatch("phone-1001-", metadata)).toBeNull();
    expect(parsePhoneDispatch(roomName, JSON.stringify({ ...route, userId: "admin" }))).toBeNull();
    expect(parsePhoneDispatch(roomName, JSON.stringify({ ...route, trunkId: "" }))).toBeNull();
    expect(parsePhoneDispatch(roomName, "invalid")).toBeNull();
  });

  it("creates a private room dispatch and recognizes normalized extensions on a repeat run", async () => {
    const client = new SipClient("http://localhost", "test", "test");
    const trunks = vi.spyOn(client, "listSipInboundTrunk").mockResolvedValue([]);
    const rules = vi.spyOn(client, "listSipDispatchRule").mockResolvedValue([]);
    const trunk = new SIPInboundTrunkInfo({
      sipTrunkId: route.trunkId, name: "receptionist-1001", numbers: ["+1001"],
      metadata: JSON.stringify({ businessId: route.businessId, extension: route.extension }),
    });
    const create = vi.spyOn(client, "createSipInboundTrunk").mockResolvedValue(trunk);
    const dispatch = vi.spyOn(client, "createSipDispatchRule").mockResolvedValue(new SIPDispatchRuleInfo());
    await ensureRoute(client, "clinic", "1001");
    expect(create).toHaveBeenCalledWith(trunk.name, ["1001"], { metadata: trunk.metadata });
    expect(dispatch).toHaveBeenCalledWith({ type: "individual", roomPrefix: "phone-1001-" }, {
      name: trunk.name, trunkIds: ["ST_test"], hidePhoneNumber: true,
      roomConfig: expect.objectContaining({
        maxParticipants: 2, agents: [expect.objectContaining({ agentName: sipAgentName, metadata })],
      }),
    });
    trunks.mockResolvedValue([trunk]);
    const saved = new SIPDispatchRuleInfo({ ...dispatch.mock.calls[0]![1], rule: {
      rule: { case: "dispatchRuleIndividual", value: { roomPrefix: "phone-1001-" } },
    } });
    rules.mockResolvedValue([saved]);
    await ensureRoute(client, "clinic", "1001");
    await expect(ensureRoute(client, "other", "1001")).rejects.toThrow("owns this extension");
    await expect(ensureRoute(client, "clinic", "*")).rejects.toThrow();
    saved.trunkIds = [];
    await expect(ensureRoute(client, "clinic", "1001")).rejects.toThrow("conflicting");
    expect(create).toHaveBeenCalledOnce();
    expect(dispatch).toHaveBeenCalledOnce();
  });
});

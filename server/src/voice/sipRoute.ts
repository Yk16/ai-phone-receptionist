import { fileURLToPath } from "node:url";
import { RoomAgentDispatch, RoomConfiguration, SipClient } from "livekit-server-sdk";
import { prisma, disconnectDatabase } from "../config/database.js";
import { env } from "../config/env.js";
import { extensionSchema, sipAgentName } from "./livekitDispatch.js";

export function localSipClient() {
  if (env.livekitUrl !== "ws://127.0.0.1:7880") {
    throw new Error("Run sip:up first. This command only configures local LiveKit.");
  }
  return new SipClient("http://127.0.0.1:7880", env.livekitApiKey, env.livekitApiSecret, {
    requestTimeout: 5, failover: false,
  });
}

// One exact inbound extension per trunk, with a separate room per call.
// A repeat invocation verifies the existing mapping and never reassigns it.
export async function ensureRoute(client: SipClient, businessId: string, number: string) {
  const extension = extensionSchema.parse(number);
  const name = "receptionist-" + extension;
  const prefix = "phone-" + extension + "-";
  const tag = JSON.stringify({ businessId, extension });
  const [trunks, rules] = await Promise.all([client.listSipInboundTrunk(), client.listSipDispatchRule()]);
  // LiveKit normalizes numeric extensions to a leading plus on readback.
  const matches = (value: string) => value === extension || value === "+" + extension;
  const conflicts = trunks.filter(t => t.name === name || !t.numbers.length || t.numbers.some(matches));
  const existing = conflicts[0];
  if (conflicts.length > 1 || (existing && (existing.name !== name || existing.metadata !== tag ||
      existing.numbers.length !== 1 || !existing.numbers.some(matches)))) {
    throw new Error("Another trunk owns this extension. Choose a different extension.");
  }
  const matching = rules.filter(r => r.name === name || !r.trunkIds.length ||
    (existing && r.trunkIds.includes(existing.sipTrunkId)));
  const rule = matching[0];
  if (rule) {
    const dispatch = rule.rule?.rule;
    const agents = rule.roomConfig?.agents;
    if (!existing || matching.length !== 1 || rule.name !== name || rule.trunkIds.length !== 1 ||
        rule.trunkIds[0] !== existing.sipTrunkId || !rule.hidePhoneNumber ||
        dispatch?.case !== "dispatchRuleIndividual" || dispatch.value.roomPrefix !== prefix ||
        agents?.length !== 1 || agents[0]?.agentName !== sipAgentName ||
        agents[0].metadata !== JSON.stringify({ businessId, extension, trunkId: existing.sipTrunkId })) {
      throw new Error("A conflicting SIP rule exists. No routing changes were made.");
    }
    return { trunk: existing, rule };
  }
  const trunk = existing ?? await client.createSipInboundTrunk(name, [extension], { metadata: tag });
  const metadata = JSON.stringify({ businessId, extension, trunkId: trunk.sipTrunkId });
  const created = await client.createSipDispatchRule({ type: "individual", roomPrefix: prefix }, {
    name, trunkIds: [trunk.sipTrunkId], hidePhoneNumber: true,
    roomConfig: new RoomConfiguration({
      maxParticipants: 2, departureTimeout: 10, emptyTimeout: 60,
      agents: [new RoomAgentDispatch({ agentName: sipAgentName, metadata })],
    }),
  });
  return { trunk, rule: created };
}

async function main() {
  const [businessId, extension, ...extra] = process.argv.slice(2);
  if (!businessId || !extensionSchema.safeParse(extension).success || !extension || extra.length) {
    throw new Error("Usage: npm --prefix server run sip:route -- <business-id> <3-8 digit extension>");
  }
  const client = localSipClient();
  const business = await prisma.business.findUnique({ where: { id: businessId }, select: { name: true } });
  if (!business) throw new Error("Unknown business ID. No routing changes were made.");
  await ensureRoute(client, businessId, extension);
  console.log("Local SIP route ready for %s at sip:%s@127.0.0.1:5060", business.name, extension);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : "Could not configure local SIP.");
    process.exitCode = 1;
  }).finally(disconnectDatabase);
}

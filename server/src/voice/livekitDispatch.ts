import { z } from "zod";

export const agentName = "local-receptionist";
export const sipAgentName = "local-phone-receptionist";
export const extensionSchema = z.string().regex(/^[1-9]\d{2,7}$/);
const phone = z.strictObject({
  businessId: z.string().min(1),
  trunkId: z.string().min(1),
  extension: extensionSchema,
});
export type PhoneRoute = z.infer<typeof phone>;

// Only the configured SIP dispatch rule supplies tenant information.
export function parsePhoneDispatch(roomName: string | undefined, metadata: string) {
  if (!roomName) return null;
  try {
    const route = phone.parse(JSON.parse(metadata));
    const prefix = "phone-" + route.extension + "-";
    if (!roomName.startsWith(prefix) || roomName.length === prefix.length) return null;
    return { ...route, roomName };
  } catch {
    return null;
  }
}

const dispatch = z.strictObject({ businessId: z.string().min(1), userId: z.string().min(1) });

// The backend supplies these values through LiveKit's server-side dispatch.
// Never use participant attributes or a data message to select a business.
export function parseDispatch(roomName: string | undefined, metadata: string) {
  if (!roomName) return null;
  try {
    const owner = dispatch.parse(JSON.parse(metadata));
    const prefix = "voice-" + owner.businessId + "-";
    if (!roomName.startsWith(prefix) || !z.uuid().safeParse(roomName.slice(prefix.length)).success) return null;
    return { ...owner, roomName, identity: "caller-" + owner.userId };
  } catch {
    return null;
  }
}

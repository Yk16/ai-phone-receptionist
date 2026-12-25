import { DashboardShell } from "@/components/layout/dashboard-shell";
import { VoiceCallProvider } from "@/components/voice/voice-call-provider";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <VoiceCallProvider>
      <DashboardShell>{children}</DashboardShell>
    </VoiceCallProvider>
  );
}

import { HouseholdProvider } from "@/components/household-provider";
import { BottomNav, SideNav } from "@/components/app-nav";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <HouseholdProvider>
      <div className="flex min-h-dvh">
        <SideNav />
        <main className="min-w-0 flex-1 pb-24 md:pb-8">{children}</main>
      </div>
      <BottomNav />
    </HouseholdProvider>
  );
}

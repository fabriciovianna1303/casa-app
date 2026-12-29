import { HouseholdProvider } from "@/components/household-provider";
import { BottomNav, SideNav } from "@/components/app-nav";
import { RecipeTrashProvider } from "@/components/recipe-trash";
import { ToastProvider } from "@/components/toast";
import { UpdateChecker } from "@/components/update-checker";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <HouseholdProvider>
      <ToastProvider>
        <RecipeTrashProvider>
          <div className="flex min-h-dvh">
            <SideNav />
            <main className="min-w-0 flex-1 pb-28 md:pb-8">{children}</main>
          </div>
          <UpdateChecker />
          <BottomNav />
        </RecipeTrashProvider>
      </ToastProvider>
    </HouseholdProvider>
  );
}

import { SiteHeader } from "@/components/site-header";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteHeader />
      {/* on a phone the bottom padding also clears the tab bar (56px and the safe area) */}
      <main
        id="main"
        className="mx-auto w-full max-w-[1280px] px-6 pb-[calc(8rem+env(safe-area-inset-bottom))] pt-[calc(var(--nav)+48px)] md:pb-24 lg:px-10"
      >
        {children}
      </main>
    </>
  );
}

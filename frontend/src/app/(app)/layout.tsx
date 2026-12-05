import { SiteHeader } from "@/components/site-header";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto w-full max-w-[1280px] px-6 pb-24 pt-[calc(var(--nav)+48px)] lg:px-10">
        {children}
      </main>
    </>
  );
}

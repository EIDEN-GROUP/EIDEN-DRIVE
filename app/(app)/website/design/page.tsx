import WebsitePart from "@/components/site/WebsitePart";

export const dynamic = "force-dynamic";

export default function WebsiteDesignPage() {
  return (
    <section className="px-0 sm:px-1 pt-1 max-w-[1600px] mx-auto">
      <WebsitePart section="design" />
    </section>
  );
}

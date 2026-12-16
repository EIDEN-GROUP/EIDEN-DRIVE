import WebsiteView from "@/components/site/WebsiteView";

export const dynamic = "force-dynamic";

// Website publishing: managers approve and take down, members follow their own requests.
export default function WebsitePage() {
  return (
    <section className="px-0 sm:px-1 pt-1 max-w-[1600px] mx-auto">
      <WebsiteView />
    </section>
  );
}

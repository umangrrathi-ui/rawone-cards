import { baseUrl, clientIp, isBot, visitorId } from "../../../lib/api";
import { hit } from "../../../lib/limiter";
import { getTagByCode, recordTap } from "../../../lib/tags";
import { buildVcard } from "../../../lib/vcard";

// Permanent link written on an NFC tag / NFC card or printed as a QR.
// What it does (open a card, a link, UPI, save a contact, run an automation) is set in Admin > Tags.
export async function GET(req, ctx) {
  try {
    const { code } = await ctx.params;
    if (!/^[a-z0-9]{8}$/.test(code)) return new Response("Not found", { status: 404 });
    if (!(await hit(`tag:ip:${clientIp(req)}`, 120, 60))) return new Response("Too many requests", { status: 429 });
    const tag = await getTagByCode(code);
    if (!tag) return new Response("Not found", { status: 404 });

    if (!isBot(req)) {
      const v = visitorId(req);
      if (await hit(`tag:v:${v}`, 30, 60)) await recordTap(tag.id, v).catch((e) => console.error("tap", e.message));
    }

    const noStore = { "cache-control": "no-store" };
    if (tag.action === "card") {
      if (!tag.cardSlug) return new Response("Not found", { status: 404 });
      return new Response(null, { status: 302, headers: { ...noStore, location: `${baseUrl()}/${tag.cardSlug}?s=${tag.kind === "qr" ? "qr" : "nfc"}` } });
    }
    if (tag.action === "link") return new Response(null, { status: 302, headers: { ...noStore, location: tag.target.url } });
    if (tag.action === "contact") {
      const file = (tag.target.name || "contact").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "contact";
      return new Response(buildVcard(tag.target, ""), {
        headers: { ...noStore, "content-type": "text/vcard; charset=utf-8", "content-disposition": `attachment; filename="${file}.vcf"` },
      });
    }
    // UPI and automation need a tap on a real page: browsers don't follow a redirect straight into an app,
    // and an automation must never run from a link preview.
    return new Response(null, { status: 302, headers: { ...noStore, location: `${baseUrl()}/tag/${tag.code}` } });
  } catch (e) {
    console.error("tag", e.message);
    return new Response("Something went wrong", { status: 500 });
  }
}

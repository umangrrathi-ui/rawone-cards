import QRCode from "qrcode";
import { baseUrl, json, toId } from "../../../../../../lib/api";
import { handle } from "../../../../../../lib/handler";
import { need } from "../../../../../../lib/auth";
import { getMyTag } from "../../../../../../lib/tags";

// QR for a tag's permanent link (/t/<code>). Print it once; change what it does any time.
export const GET = handle(async (req, ctx) => {
  const { user, res } = await need({ admin: true });
  if (res) return res;
  const id = toId((await ctx.params).id);
  const tag = id ? await getMyTag(user.id, id) : null;
  if (!tag) return json({ error: "Not found" }, 404);
  const svgWanted = new URL(req.url).searchParams.get("format") === "svg";
  const target = `${baseUrl()}/t/${tag.code}`;
  const opts = { errorCorrectionLevel: "M", margin: 2, color: { dark: "#111318", light: "#ffffff" } };
  const file = `tag-${tag.code}-qr`;
  if (svgWanted) {
    const svg = await QRCode.toString(target, { ...opts, type: "svg" });
    return new Response(svg, { headers: { "content-type": "image/svg+xml", "content-disposition": `attachment; filename="${file}.svg"` } });
  }
  const buf = await QRCode.toBuffer(target, { ...opts, width: 1200 });
  return new Response(buf, { headers: { "content-type": "image/png", "content-disposition": `attachment; filename="${file}.png"` } });
});

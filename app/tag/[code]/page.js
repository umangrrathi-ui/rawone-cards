import { notFound } from "next/navigation";
import QRCode from "qrcode";
import TagRun from "../../../components/TagRun";
import { getTagByCode, upiLink } from "../../../lib/tags";

export const dynamic = "force-dynamic";
export const metadata = { title: "RAWONE Cards", robots: { index: false, follow: false } };

export default async function TagPage({ params }) {
  const { code } = await params;
  if (!/^[a-z0-9]{8}$/.test(code)) notFound();
  const tag = await getTagByCode(code);
  if (!tag || !["upi", "hook"].includes(tag.action)) notFound();

  if (tag.action === "hook") {
    return (
      <main className="au-center">
        <div className="au-box">
          <TagRun code={tag.code} label={tag.target.label || tag.name} />
        </div>
      </main>
    );
  }

  const t = tag.target;
  const link = upiLink(t);
  const qr = await QRCode.toDataURL(link, { errorCorrectionLevel: "M", margin: 2, width: 440, color: { dark: "#111318", light: "#ffffff" } });
  return (
    <main className="au-center">
      <div className="au-box" style={{ textAlign: "center" }}>
        <h1 className="au-h">Pay {t.pn}</h1>
        <p className="au-p">
          {t.am ? <b>₹{t.am}</b> : "Enter the amount in your UPI app"}
          {t.tn ? ` · ${t.tn}` : ""}
        </p>
        <a className="ui-btn" href={link} style={{ width: "100%" }}>
          Pay with a UPI app
        </a>
        <img src={qr} alt={`UPI QR code for ${t.pn}`} width={220} height={220} style={{ margin: "24px auto 8px", display: "block", borderRadius: 12 }} />
        <p className="ui-note">On a computer? Scan this with any UPI app.</p>
        <p className="ui-note" style={{ marginTop: 8, wordBreak: "break-all" }}>
          UPI ID: <b>{t.pa}</b>
        </p>
      </div>
    </main>
  );
}

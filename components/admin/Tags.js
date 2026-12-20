"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../lib/client";

const KINDS = { nfc_tag: "NFC tag", nfc_card: "NFC card", qr: "QR code" };
const ACTIONS = { link: "Open a link", card: "Open a digital card", upi: "Take a UPI payment", contact: "Save a contact", hook: "Run an automation" };
const BLANK = { name: "", kind: "nfc_tag", action: "link", status: "on", target: {} };
const when = (d) => (d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "Never");

function summary(t) {
  const g = t.target || {};
  if (t.action === "link") return g.url;
  if (t.action === "card") return t.cardSlug ? `/${t.cardSlug}` : "Card was deleted";
  if (t.action === "upi") return `${g.pa}${g.am ? ` · ₹${g.am}` : ""}`;
  if (t.action === "contact") return [g.name, g.phone].filter(Boolean).join(" · ");
  return g.label || "Webhook";
}

function Field({ label, hint, err, children }) {
  return (
    <label className="ui-field">
      <span>{label}</span>
      {children}
      {hint && !err ? <small>{hint}</small> : null}
      {err ? <span className="ui-err">{err}</span> : null}
    </label>
  );
}

export default function Tags() {
  const [tags, setTags] = useState(null);
  const [base, setBase] = useState("");
  const [hosts, setHosts] = useState([]);
  const [form, setForm] = useState(null); // null = closed; { id?, ...tag } = open
  const [errs, setErrs] = useState({});
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState(null); // tag id waiting for an NFC tap
  const abort = useRef(null);
  const canWrite = typeof window !== "undefined" && "NDEFReader" in window;

  const load = useCallback(async () => {
    try {
      const r = await api("/api/admin/tags", { method: "GET" });
      setTags(r.tags);
      setBase(r.base);
      setHosts(r.hookHosts || []);
    } catch (e) {
      setMsg({ text: e.message });
      setTags([]);
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => {
      clearTimeout(t);
      abort.current?.abort();
    };
  }, [load]);

  const linkOf = (t) => `${base}/t/${t.code}`;
  const say = (text, ok = true) => setMsg({ text, ok });
  const setT = (k, v) => setForm((f) => ({ ...f, target: { ...f.target, [k]: v } }));
  const inT = (k, props = {}) => (
    <input className="ui-in" value={form.target[k] || ""} onChange={(e) => setT(k, e.target.value)} aria-invalid={errs[props.err || k] ? "true" : undefined} {...props} err={undefined} />
  );

  function edit(t) {
    setErrs({});
    setMsg(null);
    setForm(t ? { id: t.id, name: t.name, kind: t.kind, action: t.action, status: t.status, target: t.action === "card" ? { slug: t.cardSlug } : { ...t.target } } : { ...BLANK });
  }

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setErrs({});
    try {
      const { id, ...b } = form;
      await api(id ? `/api/admin/tags/${id}` : "/api/admin/tags", { method: id ? "PUT" : "POST", body: b });
      setForm(null);
      say(id ? "Saved. The tag does the new thing from the next tap." : "Tag added. Now write its link to the tag or download its QR.");
      load();
    } catch (x) {
      setErrs(x.data?.errors || {});
      say(x.message, false);
    }
    setBusy(false);
  }

  async function toggle(t) {
    try {
      await api(`/api/admin/tags/${t.id}`, { method: "PUT", body: { name: t.name, kind: t.kind, action: t.action, status: t.status === "on" ? "off" : "on", target: t.action === "card" ? { slug: t.cardSlug } : t.target } });
      load();
    } catch (x) {
      say(x.message, false);
    }
  }

  async function remove(t) {
    if (!window.confirm(`Delete "${t.name}"? Its link stops working and its tap history is removed.`)) return;
    try {
      await api(`/api/admin/tags/${t.id}`, { method: "DELETE" });
      say("Tag deleted");
      load();
    } catch (x) {
      say(x.message, false);
    }
  }

  async function copy(t) {
    try {
      await navigator.clipboard.writeText(linkOf(t));
      say("Link copied");
    } catch {
      say(linkOf(t));
    }
  }

  // Web NFC: Chrome on Android only. The phone waits for a tag to be held against its back.
  async function write(t) {
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setWriting(t.id);
    setMsg(null);
    try {
      const reader = new window.NDEFReader();
      await reader.write({ records: [{ recordType: "url", data: linkOf(t) }] }, { signal: ac.signal, overwrite: true });
      say(`Written. "${t.name}" is ready to tap.`);
    } catch (x) {
      if (x.name !== "AbortError") say(x.name === "NotAllowedError" ? "Allow NFC for this site, and check NFC is on in the phone's settings." : "Couldn't write to that tag. It may be locked or not NDEF. Try again or use another tag.", false);
    }
    if (abort.current === ac) setWriting(null);
  }

  return (
    <>
      {msg ? (
        <p className={`ui-alert${msg.ok ? " is-ok" : ""}`} style={{ marginBottom: 16 }} role="status">
          {msg.text}
        </p>
      ) : null}

      {form ? (
        <form className="ui-panel" onSubmit={save} style={{ marginBottom: 16, display: "grid", gap: 16, maxWidth: 640 }}>
          <h2 className="ui-h2" style={{ margin: 0 }}>
            {form.id ? "Edit tag" : "New tag"}
          </h2>
          <Field label="Name" hint="Only you see this. Example: Office desk tag" err={errs.name}>
            <input className="ui-in" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={80} aria-invalid={errs.name ? "true" : undefined} />
          </Field>
          <Field label="What is it?">
            <select className="ui-in" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
              {Object.entries(KINDS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Field label="When someone taps or scans it" err={errs.action}>
            <select className="ui-in" value={form.action} onChange={(e) => (setErrs({}), setForm({ ...form, action: e.target.value, target: {} }))}>
              {Object.entries(ACTIONS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>

          {form.action === "link" ? (
            <Field label="Link" hint="A website, catalogue PDF, Google review link, WhatsApp link, anything on the web." err={errs.url}>
              {inT("url", { inputMode: "url", placeholder: "https://" })}
            </Field>
          ) : null}
          {form.action === "card" ? (
            <Field label="Card link name" hint={`The part after ${base.replace(/^https?:\/\//, "")}/`} err={errs.slug}>
              {inT("slug", { placeholder: "umang-rathi", autoCapitalize: "none" })}
            </Field>
          ) : null}
          {form.action === "upi" ? (
            <>
              <Field label="UPI ID" err={errs.pa}>
                {inT("pa", { placeholder: "name@bank", autoCapitalize: "none" })}
              </Field>
              <Field label="Name shown to the payer" err={errs.pn}>
                {inT("pn", { maxLength: 60 })}
              </Field>
              <Field label="Amount in ₹ (optional)" hint="Leave empty to let the payer type the amount." err={errs.am}>
                {inT("am", { inputMode: "decimal" })}
              </Field>
              <Field label="Note (optional)">{inT("tn", { maxLength: 60 })}</Field>
            </>
          ) : null}
          {form.action === "contact" ? (
            <>
              <Field label="Full name" err={errs.cname}>
                {inT("name", { maxLength: 80, err: "cname" })}
              </Field>
              <Field label="Mobile number" err={errs.phone}>
                {inT("phone", { inputMode: "tel" })}
              </Field>
              <Field label="Email (optional)" err={errs.email}>
                {inT("email", { inputMode: "email", autoCapitalize: "none" })}
              </Field>
              <Field label="Job title (optional)">{inT("title", { maxLength: 80 })}</Field>
              <Field label="Company (optional)">{inT("company", { maxLength: 80 })}</Field>
              <Field label="Website (optional)" err={errs.website}>
                {inT("website", { inputMode: "url" })}
              </Field>
            </>
          ) : null}
          {form.action === "hook" ? (
            <>
              <Field
                label="Webhook link"
                hint={hosts.length ? `Must be an https link on ${hosts.join(" or ")}. The tag sends it a POST request.` : "Automation tags are off until TAG_HOOK_HOSTS is set on the server."}
                err={errs.url}
              >
                {inT("url", { inputMode: "url", placeholder: "https://", autoCapitalize: "none" })}
              </Field>
              <Field label="Shown on the phone after the tap (optional)" hint="Example: Living room lights">
                {inT("label", { maxLength: 60 })}
              </Field>
            </>
          ) : null}

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="ui-btn" type="submit" disabled={busy}>
              {form.id ? "Save tag" : "Add tag"}
            </button>
            <button className="ui-btn-ghost" type="button" onClick={() => setForm(null)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 16 }}>
          <button className="ui-btn" type="button" onClick={() => edit(null)}>
            New tag
          </button>
          <p className="ui-note">{canWrite ? "Each tag gets one permanent link. Change what it does any time." : "To write NFC tags, open this page in Chrome on an Android phone. QR codes work from any device."}</p>
        </div>
      )}

      {writing ? (
        <div className="ui-panel" style={{ marginBottom: 16, display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }} role="status">
          <b>Hold the tag against the back of your phone…</b>
          <button className="ui-btn-ghost" type="button" onClick={() => abort.current?.abort()}>
            Cancel
          </button>
        </div>
      ) : null}

      <div className="ui-panel ui-table-wrap">
        {!tags ? (
          <p className="ui-note">Loading…</p>
        ) : !tags.length ? (
          <p className="ui-note">No tags yet. Add one, then write its link to an NFC tag or print its QR.</p>
        ) : (
          <table className="ui-table">
            <thead>
              <tr>
                <th>Tag</th>
                <th>Does</th>
                <th className="num">Taps (30 days)</th>
                <th className="num">All time</th>
                <th>Last tap</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {tags.map((t) => (
                <tr key={t.id} style={t.status === "off" ? { opacity: 0.6 } : undefined}>
                  <td>
                    <b>{t.name}</b>
                    <br />
                    <span className="ui-note">
                      {KINDS[t.kind]} · /t/{t.code}
                      {t.status === "off" ? " · Off" : ""}
                    </span>
                  </td>
                  <td>
                    {ACTIONS[t.action]}
                    <br />
                    <span className="ui-note" style={{ wordBreak: "break-all" }}>
                      {summary(t)}
                    </span>
                  </td>
                  <td className="num">{t.taps30}</td>
                  <td className="num">{t.taps}</td>
                  <td>{when(t.lastTapAt)}</td>
                  <td>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {canWrite && t.kind !== "qr" ? (
                        <button className="ui-btn-ghost" style={{ minHeight: 36 }} type="button" onClick={() => write(t)} disabled={!!writing}>
                          Write to NFC
                        </button>
                      ) : null}
                      <a className="ui-btn-ghost" style={{ minHeight: 36 }} href={`/api/admin/tags/${t.id}/qr`}>
                        QR
                      </a>
                      <button className="ui-btn-ghost" style={{ minHeight: 36 }} type="button" onClick={() => copy(t)}>
                        Copy link
                      </button>
                      <button className="ui-btn-ghost" style={{ minHeight: 36 }} type="button" onClick={() => edit(t)}>
                        Edit
                      </button>
                      <button className="ui-btn-ghost" style={{ minHeight: 36 }} type="button" onClick={() => toggle(t)}>
                        {t.status === "on" ? "Turn off" : "Turn on"}
                      </button>
                      <button className="ui-btn-bad" style={{ minHeight: 36 }} type="button" onClick={() => remove(t)}>
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

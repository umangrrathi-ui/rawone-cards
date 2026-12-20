"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/client";

// Runs an automation tag. It fires from the browser (not from the link itself) so link previews and crawlers can't trigger it.
export default function TagRun({ code, label }) {
  const [state, setState] = useState("run");
  const once = useRef(false);
  const run = useCallback(async () => {
    setState("run");
    try {
      await api("/api/tag/run", { body: { code } });
      setState("ok");
    } catch (e) {
      setState(e.status === 429 ? "wait" : "bad");
    }
  }, [code]);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    run();
  }, [run]);
  const text = { run: "Running…", ok: "Done", wait: "Just ran. Wait a few seconds and try again.", bad: "That didn't work. Try again." }[state];
  return (
    <div style={{ textAlign: "center" }} aria-live="polite">
      <h1 className="au-h">{label}</h1>
      <p className="au-p">{text}</p>
      <button className="ui-btn" type="button" onClick={run} disabled={state === "run"} style={{ width: "100%" }}>
        Run again
      </button>
    </div>
  );
}

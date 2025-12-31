"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type KeyRow = {
  id: string;
  exchange: string;
  label: string | null;
  maskedKey: string;
  createdAt: string;
};

type KeysResponse = {
  ok: boolean;
  keys?: KeyRow[];
  key?: KeyRow;
  error?: string | null;
};

type ViewState = {
  status: "loading" | "idle" | "saving";
  keys: KeyRow[];
  error: string | null;
  note: string | null;
};

const initialState: ViewState = {
  status: "loading",
  keys: [],
  error: null,
  note: null,
};

export default function BinanceKeyCard() {
  const [state, setState] = useState<ViewState>(initialState);
  const [apiKey, setApiKey] = useState("");
  const [label, setLabel] = useState("");

  const loadKeys = useCallback(async () => {
    setState((prev) => ({ ...prev, status: "loading", error: null }));
    try {
      const res = await fetch("/api/me/exchange/binance/key", { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as KeysResponse | null;
      if (!data?.ok) {
        setState({
          status: "idle",
          keys: [],
          error: data?.error ?? "Unable to load Binance keys.",
          note: null,
        });
        return;
      }
      setState({
        status: "idle",
        keys: data.keys ?? [],
        error: null,
        note: null,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error ?? "Unable to load keys.");
      setState({
        status: "idle",
        keys: [],
        error: message,
        note: null,
      });
    }
  }, []);

  useEffect(() => {
    loadKeys();
  }, [loadKeys]);

  const canSave = useMemo(() => apiKey.trim().length >= 16, [apiKey]);

  const handleSave = useCallback(async () => {
    if (!canSave) {
      setState((prev) => ({ ...prev, note: "Provide a valid API key." }));
      return;
    }
    setState((prev) => ({ ...prev, status: "saving", error: null, note: null }));
    try {
      const res = await fetch("/api/me/exchange/binance/key", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ apiKey: apiKey.trim(), label: label.trim() || undefined }),
      });
      const data = (await res.json().catch(() => null)) as KeysResponse | null;
      if (!data?.ok) {
        setState((prev) => ({
          ...prev,
          status: "idle",
          error: data?.error ?? "Unable to store API key.",
        }));
        return;
      }
      setApiKey("");
      setLabel("");
      await loadKeys();
      setState((prev) => ({ ...prev, note: "Key stored." }));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error ?? "Unable to store key.");
      setState((prev) => ({ ...prev, status: "idle", error: message }));
    }
  }, [apiKey, label, canSave, loadKeys]);

  const latest = state.keys[0];

  return (
    <section className="cp-card">
      <div className="mb-3 flex flex-col gap-1">
        <div className="text-sm font-semibold">Binance API Key</div>
        <div className="text-xs cp-subtle">
          Store a read-only API key for this account. The full key is never shown again.
        </div>
      </div>

      {state.error && (
        <div className="mb-3 rounded-md border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          {state.error}
        </div>
      )}
      {state.note && !state.error && (
        <div className="mb-3 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
          {state.note}
        </div>
      )}

      {state.status === "loading" ? (
        <div className="text-xs cp-subtle">Loading current key.</div>
      ) : null}

      {latest ? (
        <div className="mb-4 flex flex-wrap items-center gap-3 text-xs">
          <span className="cp-pill-emerald">
            Binance key: {latest.maskedKey}
          </span>
          <span className="cp-subtle">
            added {new Date(latest.createdAt).toLocaleDateString()}
          </span>
          {latest.label ? (
            <span className="cp-subtle">label: {latest.label}</span>
          ) : null}
        </div>
      ) : (
        <div className="mb-4 text-xs cp-subtle">No Binance API keys stored yet.</div>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        <label className="grid gap-1">
          <span className="text-xs cp-subtle">API Key</span>
          <input
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            className="rounded-md bg-[#0f141a] border cp-border px-2 py-2 text-sm font-mono"
            placeholder="Paste your API key"
          />
        </label>
        <label className="grid gap-1">
          <span className="text-xs cp-subtle">Label (optional)</span>
          <input
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            className="rounded-md bg-[#0f141a] border cp-border px-2 py-2 text-sm"
            placeholder="e.g., Main key"
          />
        </label>
        <div className="md:col-span-2 flex flex-wrap items-center gap-3">
          <button
            className="btn btn-emerald text-xs"
            type="button"
            onClick={handleSave}
            disabled={!canSave || state.status === "saving"}
          >
            {state.status === "saving" ? "Saving." : "Save API Key"}
          </button>
          <p className="text-[11px] cp-subtle">
            Stored encrypted at rest, masked on display.
          </p>
        </div>
      </div>
    </section>
  );
}

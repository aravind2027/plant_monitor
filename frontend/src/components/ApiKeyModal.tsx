import React, { useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, Eye, EyeOff, Key, ShieldAlert, Trash2, X } from "lucide-react";
import { Lang } from "../types";
import { getStoredGeminiKey } from "../lib/api";

interface ApiKeyModalProps {
  open: boolean;
  lang: Lang;
  geminiConfigured: boolean;
  onClose: () => void;
  onSaveKey: (key: string) => Promise<void> | void;
}

export const ApiKeyModal: React.FC<ApiKeyModalProps> = ({
  open,
  lang,
  geminiConfigured,
  onClose,
  onSaveKey,
}) => {
  const [keyInput, setKeyInput] = useState<string>("");
  const [showKey, setShowKey] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);

  useEffect(() => {
    if (open) {
      setKeyInput(getStoredGeminiKey());
      setShowKey(false);
    }
  }, [open]);

  if (!open) return null;

  const isTe = lang === "te";
  const hasStoredKey = Boolean(getStoredGeminiKey()) || geminiConfigured;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveKey(keyInput.trim());
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    setSaving(true);
    try {
      setKeyInput("");
      await onSaveKey("");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="api-key-modal-title"
      data-testid="api-key-modal"
    >
      <div className="w-full max-w-lg rounded-2xl border-2 border-canopy/30 bg-white p-5 sm:p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="api-key-modal-title" className="text-lg font-black text-slate-900 flex items-center gap-2">
              <Key className="h-5 w-5 text-canopy shrink-0" />
              {isTe ? "సెట్టింగ్స్ / Gemini API కీ" : "Settings / Gemini API Key"}
            </h2>
            <div className="mt-2">
              {hasStoredKey ? (
                <span
                  data-testid="byok-status-badge"
                  className="inline-flex items-center gap-1.5 rounded-full bg-green-100 border border-green-300 px-3 py-1 text-xs font-extrabold text-green-900"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-green-700" />
                  {isTe ? "Live AI Ready (లైవ్ AI సిద్ధం)" : "Live AI Ready"}
                </span>
              ) : (
                <span
                  data-testid="byok-status-badge"
                  className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 border border-amber-300 px-3 py-1 text-xs font-extrabold text-amber-950"
                >
                  <ShieldAlert className="h-3.5 w-3.5 text-amber-700" />
                  {isTe ? "కీ లేదు — ఆఫ్‌లైన్ గైడ్ మోడ్" : "No Key — Offline Guide Mode"}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close API Key settings"
            className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
          {isTe ? (
            <>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-extrabold text-canopy underline"
              >
                Google AI Studio (aistudio.google.com/apikey)
                <ExternalLink className="h-3.5 w-3.5" />
              </a>{" "}
              నుండి ఉచిత కీ పొందండి — ఇది కేవలం మీ బ్రౌజర్‌లో మాత్రమే సేవ్ అవుతుంది.
            </>
          ) : (
            <>
              Get a free key at{" "}
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-extrabold text-canopy underline"
              >
                Google AI Studio (aistudio.google.com/apikey)
                <ExternalLink className="h-3.5 w-3.5" />
              </a>{" "}
              — saved only in your browser.
            </>
          )}
        </p>

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label
              htmlFor="byok-gemini-input"
              className="block text-xs font-extrabold uppercase tracking-wide text-slate-700 mb-1.5"
            >
              Gemini API Key
            </label>
            <div className="relative flex items-center">
              <input
                id="byok-gemini-input"
                type={showKey ? "text" : "password"}
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder="AIzaSy..."
                autoComplete="off"
                spellCheck={false}
                className="w-full min-h-[46px] rounded-xl border-2 border-slate-300 bg-slate-50 pl-3.5 pr-12 text-sm font-mono text-slate-900 focus:border-canopy focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                aria-label={showKey ? "Hide API key" : "Show API key"}
                className="absolute right-2 rounded-lg p-2 text-slate-600 hover:bg-slate-200"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={saving || (!keyInput && !hasStoredKey)}
              onClick={handleClear}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border-2 border-slate-300 bg-white px-4 text-xs font-extrabold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4 text-red-600" />
              {isTe ? "కీ తొలగించు" : "Clear Key"}
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-[42px] items-center rounded-xl px-4 text-xs font-bold text-slate-600 hover:bg-slate-100"
              >
                {isTe ? "రద్దు" : "Cancel"}
              </button>
              <button
                type="submit"
                disabled={saving || !keyInput.trim()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-canopy px-5 text-xs sm:text-sm font-black text-white shadow hover:bg-green-900 disabled:opacity-50"
              >
                <Key className="h-4 w-4" />
                {saving
                  ? isTe
                    ? "సేవ్ అవుతోంది..."
                    : "Saving..."
                  : isTe
                  ? "కీ సేవ్ చేయండి"
                  : "Save Key"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

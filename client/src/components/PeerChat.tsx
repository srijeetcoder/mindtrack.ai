import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, Lock, Send } from "lucide-react";
import { api, type Peer, type PeerMessage } from "../lib/api";
import { decryptPeer, encryptPeer, ensurePeerKey } from "../lib/peerCrypto";
import { ProfileAvatar, ProfileModal } from "./Profile";

const card = "rounded-[22px] border border-[#e3dfd2] bg-white/80 p-5 shadow-[0_8px_28px_rgba(42,45,36,.045)] backdrop-blur-[14px] sm:p-6";
type Plain = PeerMessage & { text: string };

export function PeerChat({ userId }: { userId: string }) {
  const { t, i18n } = useTranslation();
  const [peers, setPeers] = useState<Peer[]>([]);
  const [batches, setBatches] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [messages, setMessages] = useState<Plain[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [viewingProfileId, setViewingProfileId] = useState<string | null>(null);
  const privRef = useRef<CryptoKey | null>(null);
  const refreshGenRef = useRef(0);
  const refreshInFlightRef = useRef(false);
  const selected = peers.find((p) => `${p.batchId}:${p.id}` === selectedKey) ?? peers[0] ?? null;
  const fmt = (iso: string) => new Date(iso).toLocaleString(i18n.language === "bn" ? "bn-IN" : "en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

  const decryptAll = useCallback(async (peer: Peer, list: PeerMessage[]): Promise<Plain[]> => {
    if (!privRef.current || !peer.publicKey) return list.map((m) => ({ ...m, text: t("peerChat.decryptError") }));
    return Promise.all(list.map(async (m) => {
      try { return { ...m, text: await decryptPeer(privRef.current!, peer.publicKey!, m.ciphertext, m.iv) }; }
      catch { return { ...m, text: t("peerChat.decryptError") }; }
    }));
  }, [t]);

  const refresh = useCallback(async () => {
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    const gen = ++refreshGenRef.current;
    try {
    const data = await api.peers();
    if (gen !== refreshGenRef.current) return;
    setBatches(data.batches);
    setPeers((prev) => JSON.stringify(prev) === JSON.stringify(data.peers) ? prev : data.peers);
    const peer = data.peers.find((p) => `${p.batchId}:${p.id}` === selectedKey) ?? data.peers[0];
    if (peer) {
      const { messages: list } = await api.peerMessages(peer.batchId, peer.id);
      const plain = await decryptAll(peer, list);
      if (gen !== refreshGenRef.current) return;
      setMessages((prev) => {
        const pending = prev.filter((m) => m.id.startsWith("temp-"));
        const merged = [...plain, ...pending.filter((p) => !plain.some((m) => m.text === p.text && m.senderId === p.senderId))];
        return JSON.stringify(prev) === JSON.stringify(merged) ? prev : merged;
      });
      list.filter((m) => m.recipientId === userId && !m.readAt)
        .forEach((m) => void api.markPeerRead(m.id).catch(() => {}));
    } else setMessages([]);
    } finally { refreshInFlightRef.current = false; }
  }, [decryptAll, selectedKey, userId]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { privateKey, publicKeyB64 } = await ensurePeerKey(userId);
        privRef.current = privateKey;
        await api.publishPeerKey(publicKeyB64);
        if (alive) await refresh();
      } catch { if (alive) setError(t("peerChat.loadError")); }
      finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  useEffect(() => {
    if (loading) return;
    const id = window.setInterval(() => { if (!document.hidden) void refresh().catch(() => {}); }, 3000);
    return () => window.clearInterval(id);
  }, [loading, refresh]);

  useEffect(() => { if (!loading) void refresh().catch(() => {}); }, [selectedKey]); // eslint-disable-line

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!selected?.publicKey || !privRef.current || !draft.trim() || sending) return;
    const text = draft.trim();
    const tempId = `temp-${Date.now()}`;
    setSending(true); setError(null); setDraft("");
    setMessages((prev) => [...prev, { id: tempId, batchId: selected.batchId, senderId: userId, recipientId: selected.id, ciphertext: "", iv: "", createdAt: new Date().toISOString(), readAt: null, text }]);
    try {
      const { ciphertext, iv } = await encryptPeer(privRef.current, selected.publicKey, text);
      const { message } = await api.sendPeerMessage(selected.batchId, selected.id, ciphertext, iv);
      setMessages((prev) => [...prev.filter((m) => m.id !== tempId), { ...message, text }]);
    } catch {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setDraft(text); setError(t("peerChat.sendError"));
    } finally { setSending(false); }
  }

  return (
    <div className="space-y-5">
      {viewingProfileId && (
        <ProfileModal userId={viewingProfileId} isSelf={false} onClose={() => setViewingProfileId(null)} />
      )}
      <section className={card}>
        <h2 className="flex items-center gap-2 text-lg font-semibold"><Lock className="h-5 w-5 text-[#3c4f3a]" />{t("peerChat.title")}</h2>
        <p className="mt-1 text-sm leading-relaxed text-[#65685c]">{t("peerChat.copy")}</p>
        <p className="mt-2 text-xs leading-relaxed text-[#755c24]">{t("peerChat.deviceWarning")}</p>
        {error && <p role="alert" className="alert-error mt-4 px-4 py-3 text-sm">{error}</p>}
        {loading ? <p className="mt-4 flex items-center gap-2 text-sm text-[#65685c]"><Loader2 className="h-4 w-4 animate-spin" />{t("peerChat.loading")}</p>
        : batches.length === 0 ? <p className="empty-state mt-4">{t("peerChat.noBatch")}</p>
        : peers.length === 0 ? <p className="empty-state mt-4">{t("peerChat.noPeers")}</p>
        : (
          <>
            <p id="peer-select-label" className="mt-4 block text-[13px] font-semibold">{t("peerChat.choosePeer")}</p>
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-labelledby="peer-select-label">
              {peers.map((p) => {
                const key = `${p.batchId}:${p.id}`;
                return (
                  <button key={key} type="button" title={`${p.displayName || p.name} · ${p.batchName}`} onClick={() => { refreshGenRef.current++; refreshInFlightRef.current = false; setMessages([]); setDraft(""); setSelectedKey(key); }}
                    className={`inline-flex min-h-11 max-w-full items-center rounded-full py-1 pl-1 pr-4 text-sm font-semibold sm:max-w-[320px] ${selected && key === `${selected.batchId}:${selected.id}` ? "bg-[#3c4f3a] text-white" : "border border-[#e3dfd2] bg-[#FFFDF6]"}`}>
                    <ProfileAvatar name={p.name} displayName={p.displayName} avatarColor={p.avatarColor} size="sm" />
                    <span className="ml-2 min-w-0 truncate">{p.displayName || p.name} · {p.batchName}</span>
                    {p.unread > 0 && <span className="ml-2 shrink-0 rounded-full bg-[#b45309] px-2 py-0.5 text-[11px] text-white">{p.unread} {t("peerChat.unread")}</span>}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </section>

      {selected && (
        <section className={card} aria-live="polite">
          <h3 className="flex flex-wrap items-center gap-2 font-semibold">
            <button
              type="button" onClick={() => setViewingProfileId(selected.id)}
              aria-label={t("profile.viewProfile", { name: selected.displayName || selected.name })}
              className="inline-flex min-h-11 items-center gap-2 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a]"
            >
              <ProfileAvatar name={selected.name} displayName={selected.displayName} avatarColor={selected.avatarColor} size="sm" />
              {selected.displayName || selected.name}
            </button>
            <span className="rounded-full bg-[#eef0e4] px-2.5 py-1 text-[11px] font-bold text-[#3c4f3a]"><Lock className="mr-1 inline h-3 w-3" />{t("peerChat.encrypted")}</span>
          </h3>
          {!selected.publicKey ? <p className="empty-state mt-3">{selected.name} {t("peerChat.peerNoKey")}</p>
          : messages.length === 0 ? <p className="empty-state mt-3">{t("peerChat.noMessages")}</p>
          : (
            <ul className="mt-4 space-y-2.5">
              {messages.map((m) => {
                const mine = m.senderId === userId;
                return (
                  <li key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                    <div className={`max-w-[85%] rounded-2xl px-4 py-3 sm:max-w-[70%] ${mine ? "bg-[#3c4f3a] text-white" : "border border-[#e3dfd2] bg-[#FFFDF6]"}`}>
                      <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm leading-relaxed">{m.text}</p>
                      <p className={`mt-1 text-[11px] ${mine ? "text-white/85" : "text-[#65685c]"}`}>{mine ? t("peerChat.you") : selected.name} · {fmt(m.createdAt)}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <form onSubmit={send} className="mt-5 flex flex-col gap-2.5 sm:flex-row">
            <input aria-label={t("peerChat.placeholder")} data-allow-paste value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t("peerChat.placeholder")}
              className="input-field min-h-11 flex-1 px-3.5 py-2.5 text-sm" maxLength={2000} disabled={!selected.publicKey} />
            <button type="submit" disabled={sending || !draft.trim() || !selected.publicKey}
              className="btn-primary btn-pill min-h-11 shrink-0 px-4 text-sm disabled:opacity-50">
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{sending ? t("peerChat.sending") : t("peerChat.send")}
            </button>
          </form>
        </section>
      )}
    </div>
  );
}

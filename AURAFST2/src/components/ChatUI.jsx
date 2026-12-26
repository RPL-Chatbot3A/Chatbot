import React, { useState, useEffect, useRef } from "react";
import { validateAndSanitizeTopic } from "../utils/chatValidator";
import { askGeminiFST, findInstantAnswer } from "../services/geminiService";
import { fetchGuestQuota } from "../services/ragService";
import {
  GUEST_QUERY_LIMIT,
  getOrCreateGuestId,
  getGuestQueryCount,
  setGuestQueryCount,
  getGuestMessages,
  saveGuestMessages,
  clearGuestChatState,
} from "../services/guestService";

import {
  createConversation,
  getConversations,
  getMessages,
  saveUserMessage,
  saveAssistantMessage,
  updateConversationTime,
  deleteConversation,
} from "../services/chatHistory";

import QuickReplyButtons from "./QuickReplyButtons";
import FormattedMessage from "./FormattedMessage";
import MascotCharacter from "./MascotCharacter";
import StagingBadge from "./StagingBadge";
import {
  Send,
  Plus,
  Maximize2,
  Minimize2,
  PanelLeft,
  PanelLeftOpen,
  GraduationCap,
  FileText,
  School,
  Code2,
  Sun,
  Moon,
  Copy,
  Check,
  ChevronDown,
  LogIn,
} from "lucide-react";

/**
 * 4 Kartu Opsi Cepat untuk Tampilan Awal Hero (Sesuai Desain Referensi)
 */
const HERO_ACTION_CARDS = [
  {
    id: "krs",
    title: "Informasi KRS & SKS",
    subtitle: "Beban SKS & alur pengisian portal",
    icon: <GraduationCap size={20} className="text-sky-500" />,
    query: "Bagaimana jadwal dan alur pengisian KRS di FST?",
  },
  {
    id: "sidang",
    title: "Syarat Sidang TA",
    subtitle: "Pendaftaran skripsi & munaqasyah",
    icon: <FileText size={20} className="text-emerald-500" />,
    query: "Apa saja syarat dan ketentuan mendaftar Sidang Tugas Akhir (TA)?",
  },
  {
    id: "pmb",
    title: "Info PMB & Prodi",
    subtitle: "Jalur masuk & kebijakan transfer",
    icon: <School size={20} className="text-amber-500" />,
    query: "Apa saja program studi dan jalur pendaftaran PMB di FST?",
  },
  {
    id: "sains",
    title: "Sains & Koding",
    subtitle: "Tanya rumus matematika & materi kuliah",
    icon: <Code2 size={20} className="text-purple-500" />,
    query: "Bantu saya memahami materi kuliah sains dan teknologi di FST",
  },
];

/**
 * Komponen Utama ChatUI untuk Chatbot AURA-FST (FR-001)
 * Dilengkapi dengan Multi-turn Context Memory (Konteks Percakapan Nyambung),
 * FormattedMessage Regex Bold disempurnakan, dan Transisi Halus.
 */
export const ChatUI = ({
  theme = "dark",
  onToggleTheme,
  onNewChat,
  isSidebarOpen,
  onOpenSidebar,
  onToggleSidebar,
  externalPrompt,
  session = null,
  onOpenAuth,
  onLogout,
  onHistoryChange,
}) => {
  const isDark = theme === "dark";

  // Inisialisasi awal: jika guest, pulihkan percakapan tamu dari localStorage agar tahan refresh
  const [messages, setMessages] = useState(() =>
    session?.user?.id ? [] : getGuestMessages()
  );
  const [guestId] = useState(() => getOrCreateGuestId());
  const [guestQueryCount, setGuestQueryCountState] = useState(() =>
    getGuestQueryCount()
  );
  const guestRemaining = Math.max(GUEST_QUERY_LIMIT - guestQueryCount, 0);
  const [inputText, setInputText] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [isExpanded, setIsExpanded] = useState(false);
  const [showExpandBtn, setShowExpandBtn] = useState(false);
  const [isMultiline, setIsMultiline] = useState(false);

  // State Feedback Salin Pesan (Copy)
  const [copiedId, setCopiedId] = useState(null);

  // State Tombol Scroll ke Bawah
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  // State untuk riwayat percakapan Supabase
  const [userId, setUserId] = useState(null);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [conversations, setConversations] = useState([]);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);

  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);
  const mainContainerRef = useRef(null);
  const messagesRef = useRef(messages);

  useEffect(() => {
    messagesRef.current = messages;
    if (!userId) {
      saveGuestMessages(messages);
    }
  }, [messages, userId]);

  // Sinkronisasi sesi login, migrasi percakapan guest -> akun, & sinkronisasi kuota server
  useEffect(() => {
    let cancelled = false;

    const syncSessionAndHistory = async () => {
      const activeUserId = session?.user?.id || null;

      if (activeUserId) {
        setUserId(activeUserId);
        try {
          setIsHistoryLoading(true);

          // Jika pengguna baru saja login dari mode guest dan memiliki percakapan aktif,
          // simpan percakapan tersebut ke Supabase agar riwayat tetap terjaga.
          const pendingGuestMessages = messagesRef.current || [];
          if (!activeConversationId && pendingGuestMessages.length > 0) {
            const firstUserMsg = pendingGuestMessages.find(
              (m) => m?.sender === "user" && m?.text
            );
            if (firstUserMsg) {
              const titleText = String(firstUserMsg.text).trim();
              const title =
                titleText.length > 30
                  ? `${titleText.substring(0, 30)}...`
                  : titleText || "Percakapan Baru";
              const newConv = await createConversation(activeUserId, title);
              if (newConv && !cancelled) {
                for (const m of pendingGuestMessages) {
                  if (!m?.text) continue;
                  if (m.sender === "user") {
                    await saveUserMessage(newConv.id, activeUserId, m.text);
                  } else {
                    await saveAssistantMessage(newConv.id, activeUserId, m.text);
                  }
                }
                await updateConversationTime(newConv.id);
                setActiveConversationId(newConv.id);
                clearGuestChatState();
              }
            }
          }

          const history = await getConversations(activeUserId);
          if (!cancelled) {
            setConversations(history || []);
          }
        } catch (error) {
          console.warn("Gagal menyinkronkan riwayat percakapan:", error?.message);
        } finally {
          if (!cancelled) setIsHistoryLoading(false);
        }
      } else {
        setUserId(null);
        setConversations([]);
        setActiveConversationId(null);
        setIsHistoryLoading(false);

        const serverQuota = await fetchGuestQuota(guestId);
        if (!cancelled && serverQuota && typeof serverQuota.used === "number") {
          const synced = Math.max(getGuestQueryCount(), serverQuota.used);
          setGuestQueryCount(synced);
          setGuestQueryCountState(synced);
        }
      }
    };

    syncSessionAndHistory();

    return () => {
      cancelled = true;
    };
  }, [session?.user?.id, guestId]);

  // Auto-scroll halus ke pesan terbaru setiap kali pesan dikirim/diterima
  const scrollToBottom = (behavior = "smooth") => {
    messagesEndRef.current?.scrollIntoView({ behavior });
  };

  useEffect(() => {
    if ((messages || []).length > 0) {
      scrollToBottom("smooth");
    }
  }, [messages, isLoading]);

  // Listener Scroll Container untuk menampilkan tombol "Scroll ke Bawah"
  const handleScroll = () => {
    const el = mainContainerRef.current;
    if (!el) return;
    const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distanceToBottom > 140);
  };

  // Mengatur tinggi otomatis textarea & visibilitas tombol Maximize
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;

    if (!inputText) {
      el.style.height = "auto";
      setIsExpanded(false);
      setShowExpandBtn(false);
      setIsMultiline(false);
      return;
    }

    el.style.height = "auto";
    const newHeight = el.scrollHeight;

    if (newHeight > 56) {
      setIsMultiline(true);
      setShowExpandBtn(true);
    } else {
      setIsMultiline(false);
      setShowExpandBtn(false);
      setIsExpanded(false);
    }

    if (isExpanded) {
      el.style.height = "160px";
    } else {
      el.style.height = `${Math.min(newHeight, 120)}px`;
    }
  }, [inputText, isExpanded]);

  // Eksekusi prompt eksternal dari tombol quick card atau sidebar menu
  useEffect(() => {
    if (externalPrompt?.text) {
      handleSendMessage(externalPrompt.text);
    }
  }, [externalPrompt]);

  // Fungsi Salin Teks Jawaban AI
  const handleCopyMessage = async (id, text) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 2000);
    } catch (err) {
      console.warn("Gagal menyalin teks:", err);
    }
  };

  // Membuka percakapan lama dari Supabase (khusus user yang sudah login)
  const handleOpenConversation = async (conversationId) => {
    if (!userId || conversationId === activeConversationId) return;

    try {
      setIsLoading(true);
      const historyMessages = await getMessages(conversationId);

      const formatted = (historyMessages || []).map((msg) => ({
        id: msg.id,
        sender: msg.role === "user" ? "user" : "bot",
        text: msg.content,
        timestamp: new Date(msg.created_at).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      }));

      setMessages(
        formatted.length > 0
          ? formatted
          : [
              {
                id: "empty-history",
                sender: "bot",
                text: "Percakapan ini belum memiliki riwayat pesan.",
                timestamp: new Date().toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                }),
              },
            ],
      );
      setActiveConversationId(conversationId);
      setErrorMessage("");
    } catch (error) {
      console.error("Gagal memuat pesan percakapan:", error);
      setErrorMessage("Gagal memuat percakapan dari riwayat.");
    } finally {
      setIsLoading(false);
    }
  };

  // Menghapus percakapan dari Supabase
  const handleDeleteConversation = async (conversationId) => {
    if (!userId) return;
    try {
      const success = await deleteConversation(conversationId);
      if (success) {
        setConversations((prev) =>
          (prev || []).filter((c) => c.id !== conversationId),
        );
        if (activeConversationId === conversationId) {
          handleNewChat();
        }
      }
    } catch (error) {
      console.error("Gagal menghapus percakapan:", error);
    }
  };

  // Memulai chat baru -> kembali ke tampilan awal (Hero Screen)
  const handleNewChat = () => {
    setActiveConversationId(null);
    setInputText("");
    setErrorMessage("");
    setMessages([]);
    if (!userId) {
      saveGuestMessages([]);
    }
  };

  // Mengirim data riwayat ke parent (App.jsx) untuk ditampilkan di Sidemenu
  useEffect(() => {
    if (onHistoryChange) {
      onHistoryChange({
        conversations: conversations || [],
        isLoading: isHistoryLoading,
        onOpen: handleOpenConversation,
        onDelete: handleDeleteConversation,
        onNewChat: handleNewChat,
      });
    }
  }, [conversations, isHistoryLoading, activeConversationId]);

  // Handler pengiriman pesan utama: pertanyaan pengguna langsung jadi bubble chat pertama
  const handleSendMessage = async (textToSend) => {
    const rawText = textToSend || inputText;
    if (!rawText || !String(rawText).trim() || isLoading) return;

    setErrorMessage("");

    const validation = validateAndSanitizeTopic(String(rawText));
    if (!validation.isValid) {
      setErrorMessage(
        validation.errorMessage || validation.message || "Pesan tidak valid.",
      );
      return;
    }

    // Ambil string teks bersih dengan aman
    const cleanText =
      validation.sanitizedTopic ||
      validation.sanitizedText ||
      String(rawText).trim();

    if (!cleanText) {
      setErrorMessage("Pesan tidak boleh kosong.");
      return;
    }

    // Validasi kuota guest sebelum mengirim pertanyaan ke-6
    if (!userId && guestQueryCount >= GUEST_QUERY_LIMIT) {
      const limitMsg =
        "Kuota 5 pertanyaan untuk mode tamu telah habis. Silakan login untuk melanjutkan percakapan.";
      setErrorMessage(limitMsg);
      onOpenAuth?.(limitMsg);
      return;
    }

    const timestamp = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });

    // Ambil riwayat chat sebelum pesan baru ditambahkan untuk dikirim ke Gemini (Multi-turn Context)
    const currentChatHistory = (messages || [])
      .filter((m) => m && m.text && String(m.text).trim())
      .slice(-10)
      .map((m) => ({
        role: m.sender === "user" ? "user" : "model",
        text: String(m.text).trim(),
      }));

    // 1. OPTIMISTIC UI UPDATE: Pertanyaan langsung tampil sebagai bubble chat pertama
    const userMsg = {
      id: `user-${Date.now()}`,
      sender: "user",
      text: cleanText,
      timestamp,
    };

    // ========================================================
    // 2. CEK RESPONS INSTAN CEPAT (UNTUK QUICK CHAT & SALAM)
    // ========================================================
    const instantResponse = findInstantAnswer(cleanText);

    if (instantResponse) {
      if (!userId) {
        // Mode guest tetap memvalidasi kuota & rate limit ke server
        setMessages((prev) => [...(prev || []), userMsg]);
        setInputText("");
        setIsLoading(true);
        setTimeout(() => scrollToBottom("smooth"), 50);

        try {
          const res = await askGeminiFST(cleanText, currentChatHistory, undefined, {
            isGuest: true,
            guestId,
          });
          const nextUsed =
            typeof res === "object" && res?.guestQuota?.used !== undefined
              ? res.guestQuota.used
              : guestQueryCount + 1;
          setGuestQueryCount(nextUsed);
          setGuestQueryCountState(nextUsed);

          const botMsg = {
            id: `bot-${Date.now()}`,
            sender: "bot",
            text: instantResponse,
            timestamp,
          };
          setMessages((prev) => [...(prev || []), botMsg]);
        } catch (guestErr) {
          if (guestErr?.code === "GUEST_QUOTA_EXCEEDED") {
            setMessages((prev) =>
              (prev || []).filter((m) => m.id !== userMsg.id)
            );
            setGuestQueryCount(GUEST_QUERY_LIMIT);
            setGuestQueryCountState(GUEST_QUERY_LIMIT);
            setErrorMessage(guestErr.message);
            onOpenAuth?.(guestErr.message);
          } else if (guestErr?.code === "RATE_LIMITED") {
            setMessages((prev) =>
              (prev || []).filter((m) => m.id !== userMsg.id)
            );
            setErrorMessage(guestErr.message);
          } else {
            // Fallback jika Edge Function belum terdeploy / offline: tetap hitung kuota lokal & tampilkan jawaban instan tanpa error "Sesi login tidak ditemukan"
            const nextUsed = guestQueryCount + 1;
            setGuestQueryCount(nextUsed);
            setGuestQueryCountState(nextUsed);
            const botMsg = {
              id: `bot-${Date.now()}`,
              sender: "bot",
              text: instantResponse,
              timestamp,
            };
            setMessages((prev) => [...(prev || []), botMsg]);
          }
        } finally {
          setIsLoading(false);
        }
        return;
      }

      const botMsg = {
        id: `bot-${Date.now()}`,
        sender: "bot",
        text: instantResponse,
        timestamp,
      };

      // Tampilkan langsung tanpa delay loading!
      setMessages((prev) => [...(prev || []), userMsg, botMsg]);
      setInputText("");
      setIsLoading(false);
      setTimeout(() => scrollToBottom("smooth"), 30);

      // Simpan riwayat percakapan ke Supabase di latar belakang secara asinkron (non-blocking)
      if (userId) {
        (async () => {
          try {
            let currentConvId = activeConversationId;
            if (!currentConvId) {
              const textForTitle = cleanText || "Percakapan";
              const title =
                textForTitle.length > 30
                  ? `${textForTitle.substring(0, 30)}...`
                  : textForTitle;

              const newConv = await createConversation(userId, title);
              if (newConv) {
                currentConvId = newConv.id;
                setActiveConversationId(newConv.id);
                setConversations((prev) => [newConv, ...(prev || [])]);
              }
            }

            if (currentConvId) {
              await saveUserMessage(currentConvId, userId, cleanText);
              await saveAssistantMessage(
                currentConvId,
                userId,
                instantResponse,
              );
              await updateConversationTime(currentConvId);
            }
          } catch (dbErr) {
            console.warn(
              "Penyimpanan riwayat instan ke Supabase dilewati:",
              dbErr?.message,
            );
          }
        })();
      }
      return;
    }

    // ========================================================
    // 3. JIKA PERTANYAAN KHUSUS (PANGGIL GEMINI DENGAN NON-BLOCKING SUPABASE)
    // ========================================================
    setMessages((prev) => [...(prev || []), userMsg]);
    setInputText("");
    setIsLoading(true);

    // Auto-scroll ke bawah saat pengguna mengirim pesan
    setTimeout(() => scrollToBottom("smooth"), 50);

    // Simpan pesan user ke Supabase di background agar tidak menahan pemanggilan API
    let saveConversationPromise = null;
    if (userId) {
      saveConversationPromise = (async () => {
        try {
          let currentConvId = activeConversationId;
          if (!currentConvId) {
            const textForTitle = cleanText || "Percakapan";
            const title =
              textForTitle.length > 30
                ? `${textForTitle.substring(0, 30)}...`
                : textForTitle;

            const newConv = await createConversation(userId, title);
            if (newConv) {
              currentConvId = newConv.id;
              setActiveConversationId(newConv.id);
              setConversations((prev) => [newConv, ...(prev || [])]);
            }
          }

          if (currentConvId) {
            await saveUserMessage(currentConvId, userId, cleanText);
            await updateConversationTime(currentConvId);
          }
          return currentConvId;
        } catch (dbErr) {
          console.warn(
            "Penyimpanan pesan user ke Supabase dilewati:",
            dbErr?.message,
          );
          return activeConversationId;
        }
      })();
    }

    // Pemanggilan API Gemini / RAG dengan riwayat sesi aktif
    let aiResponseText = "";
    try {
      const response = await askGeminiFST(
        cleanText,
        currentChatHistory,
        undefined,
        { isGuest: !userId, guestId }
      );
      aiResponseText =
        typeof response === "object" && response !== null
          ? response.text || response.response
          : response;

      if (!userId) {
        const nextUsed =
          typeof response === "object" && response?.guestQuota?.used !== undefined
            ? response.guestQuota.used
            : guestQueryCount + 1;
        setGuestQueryCount(nextUsed);
        setGuestQueryCountState(nextUsed);
      }

      const botMsg = {
        id: `bot-${Date.now()}`,
        sender: "bot",
        text: aiResponseText,
        timestamp: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      };

      setMessages((prev) => [...(prev || []), botMsg]);

      // Simpan balasan bot ke Supabase setelah percakapan siap
      if (userId && saveConversationPromise) {
        saveConversationPromise.then(async (convId) => {
          if (convId) {
            try {
              await saveAssistantMessage(convId, userId, aiResponseText);
              await updateConversationTime(convId);
            } catch (saveErr) {
              console.warn(
                "Gagal menyimpan balasan bot ke Supabase:",
                saveErr?.message,
              );
            }
          }
        });
      }
    } catch (geminiError) {
      console.error(
        "Detail error asli saat memanggil Gemini API:",
        geminiError,
      );
      if (!userId && geminiError?.code === "GUEST_QUOTA_EXCEEDED") {
        setMessages((prev) => (prev || []).filter((m) => m.id !== userMsg.id));
        setGuestQueryCount(GUEST_QUERY_LIMIT);
        setGuestQueryCountState(GUEST_QUERY_LIMIT);
        setErrorMessage(geminiError.message);
        onOpenAuth?.(geminiError.message);
        setIsLoading(false);
        return;
      }
      if (!userId && geminiError?.code === "RATE_LIMITED") {
        setMessages((prev) => (prev || []).filter((m) => m.id !== userMsg.id));
        setErrorMessage(geminiError.message);
        setIsLoading(false);
        return;
      }
      const fallbackMsg = {
        id: `bot-err-${Date.now()}`,
        sender: "bot",
        text: "Maaf, terjadi kendala saat memproses jawaban. Silakan coba sesaat lagi.",
        timestamp: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      };
      setMessages((prev) => [...(prev || []), fallbackMsg]);
      setIsLoading(false);
      return;
    } finally {
      setIsLoading(false);
    }

    // ========================================================
    // 4. SIMPAN JAWABAN BOT KE SUPABASE (ISOLATED TRY-CATCH)
    // ========================================================
    if (userId && currentConvId && aiResponseText) {
      try {
        await saveAssistantMessage(currentConvId, userId, aiResponseText);
      } catch (dbAssistantErr) {
        console.error(
          "Catatan: Gagal menyimpan jawaban AI ke Supabase (jawaban tetap tampil di UI):",
          dbAssistantErr,
        );
      }
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    handleSendMessage();
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  // Tampilan Hero aktif jika belum ada pesan yang dikirim
  const isInitialWelcome = (messages || []).length === 0;

  return (
    <div
      className={`relative h-full flex flex-col justify-between overflow-hidden select-text transition-colors duration-200 ${
        isDark ? "bg-slate-900 text-zinc-100" : "bg-slate-50 text-slate-800"
      }`}
    >
      {!isSidebarOpen && (
        <div
          className={`absolute inset-y-0 left-0 z-20 hidden md:flex w-12 flex-col items-center gap-1 border-r pt-1.5 sm:pt-2.5 ${
            isDark ? "border-slate-800" : "border-slate-200"
          }`}
        >
          <button
            type="button"
            onClick={onOpenSidebar || onToggleSidebar}
            aria-label="Buka sidebar"
            title="Buka sidebar"
            className={`group flex h-10 w-10 items-center justify-center rounded-lg transition-colors cursor-pointer ${
              isDark
                ? "text-slate-300 hover:bg-slate-800 hover:text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <PanelLeft size={20} className="block group-hover:hidden" />
            <PanelLeftOpen size={20} className="hidden group-hover:block" />
          </button>
          <button
            type="button"
            onClick={onNewChat}
            aria-label="Percakapan Baru"
            title="Percakapan Baru"
            className={`flex h-10 w-10 items-center justify-center rounded-lg transition-colors cursor-pointer ${
              isDark
                ? "text-sky-400 hover:bg-slate-800 hover:text-sky-300"
                : "text-sky-600 hover:bg-slate-100 hover:text-sky-700"
            }`}
          >
            <Plus size={20} />
          </button>
        </div>
      )}

      {/* Header Halaman Chat */}
      <header
        className={`relative shrink-0 flex items-center justify-between py-2.5 sm:py-3 transition-colors duration-200 ${
          isSidebarOpen ? "px-3 sm:px-6" : "px-3 sm:px-6 md:pl-16 md:pr-6"
        } ${
          isDark
            ? "bg-slate-900/90"
            : "bg-white/90 shadow-xs"
        }`}
      >
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          {/* Tombol Buka Sidebar Khusus Layar Mobile (< md) */}
          <button
            type="button"
            onClick={onOpenSidebar || onToggleSidebar}
            aria-label="Buka sidebar"
            title="Buka sidebar"
            className={`p-1.5 -ml-1 rounded-lg transition-colors cursor-pointer md:hidden shrink-0 ${
              isDark
                ? "text-slate-300 hover:bg-slate-800 hover:text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <PanelLeft size={20} />
          </button>

          {/* Maskot Avatar Mini di Header */}
          <div
            className={`flex items-center gap-2 select-none min-w-0 transition-all ${
              isSidebarOpen ? "md:opacity-0" : "opacity-100"
            }`}
          >
            <MascotCharacter size="xs" theme={theme} isSpeaking={isLoading} />
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`font-semibold text-sm sm:text-base tracking-tight truncate ${
                  isDark ? "text-zinc-100" : "text-slate-900"
                }`}
              >
                AURA-FST
              </span>
              <StagingBadge />
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                {isLoading ? "Berbicara..." : "Online"}
              </span>
            </div>
          </div>
        </div>

        {/* Pojok Kanan Header: Tombol Switch Tema & Status */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={
                isDark ? "Beralih ke Mode Terang" : "Beralih ke Mode Gelap"
              }
              title={
                isDark ? "Beralih ke Mode Terang" : "Beralih ke Mode Gelap"
              }
              className={`p-2 rounded-full transition-all cursor-pointer border ${
                isDark
                  ? "bg-slate-800 hover:bg-slate-700 text-amber-400 hover:text-amber-300 border-slate-700/80 shadow-xs"
                  : "bg-slate-100 hover:bg-slate-200 text-slate-700 hover:text-slate-900 border-slate-300 shadow-xs"
              }`}
            >
              {isDark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
          )}

          {/* Sembunyikan teks di layar mobile/kecil (< 640px) agar header tidak sempit */}
          <span
            className={`text-xs hidden sm:inline ${
              isDark ? "text-slate-400" : "text-slate-500"
            }`}
          >
            Academic Chatbot FST
          </span>
        </div>
        <span
          aria-hidden="true"
          className={`absolute bottom-0 right-0 h-px ${
            isSidebarOpen ? "left-0" : "left-0 md:left-12"
          } ${isDark ? "bg-slate-800" : "bg-slate-200"}`}
        />
      </header>

      {/* Area Konten Utama: Padding atas lega agar maskot tidak terpotong, padding bawah pb-32/36 agar kartu tidak tertutup input */}
      <main
        ref={mainContainerRef}
        onScroll={handleScroll}
        className={`flex-1 overflow-y-auto ${
          isSidebarOpen
            ? "px-3 sm:px-6 pt-5 sm:pt-8"
            : "px-3 sm:px-6 md:pl-16 md:pr-6 pt-5 sm:pt-8 md:pt-12"
        } pb-32 sm:pb-36 flex flex-col justify-between`}
      >
        {isInitialWelcome ? (
          /* TAMPILAN HERO: KARAKTER MURNI MELAYANG DI TENGAH DENGAN SPACING LEGA */
          <div className="my-auto flex flex-col items-center justify-center text-center max-w-2xl mx-auto w-full pt-2 sm:pt-4 pb-6 transition-all duration-300">
            {/* Karakter Maskot SVG Murni Tanpa Kotak Background */}
            <div className="mb-3 sm:mb-4">
              <MascotCharacter size="hero" theme={theme} />
            </div>

            {/* Sapaan Karakter */}
            <h1
              className={`text-2xl sm:text-3xl font-bold tracking-tight mb-2 ${
                isDark ? "text-white" : "text-slate-900"
              }`}
            >
              Halo! Aku AURA-FST
            </h1>
            <p
              className={`text-xs sm:text-sm max-w-md leading-relaxed mb-6 sm:mb-8 px-2 ${
                isDark ? "text-slate-300" : "text-slate-600"
              }`}
            >
              Siap nemenin kamu ngobrol, eksplorasi materi sains &amp;
              teknologi, serta bantu kebutuhan informasi akademik FST dengan
              cepat.
            </p>

            {/* 4 Kartu Opsi Cepat / Quick Cards (Sesuai Desain Referensi) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-3.5 w-full max-w-lg text-left px-1 sm:px-0">
              {HERO_ACTION_CARDS.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => handleSendMessage(card.query)}
                  className={`p-3.5 rounded-2xl border text-left transition-all duration-200 group cursor-pointer shadow-xs hover:shadow-md hover:scale-[1.02] ${
                    isDark
                      ? "bg-slate-800/90 hover:bg-slate-750 border-slate-700/80 hover:border-sky-500/50"
                      : "bg-white hover:bg-slate-50 border-slate-200/90 hover:border-sky-400 shadow-slate-100"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`p-2 rounded-xl shrink-0 transition-colors ${
                        isDark
                          ? "bg-slate-700/60 group-hover:bg-slate-700"
                          : "bg-slate-100 group-hover:bg-sky-50"
                      }`}
                    >
                      {card.icon}
                    </div>
                    <div className="min-w-0">
                      <h3
                        className={`text-xs sm:text-sm font-semibold transition-colors ${
                          isDark
                            ? "text-zinc-100 group-hover:text-sky-300"
                            : "text-slate-900 group-hover:text-sky-600"
                        }`}
                      >
                        {card.title}
                      </h3>
                      <p
                        className={`text-[11px] mt-0.5 truncate ${
                          isDark ? "text-slate-400" : "text-slate-500"
                        }`}
                      >
                        {card.subtitle}
                      </p>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          /* TAMPILAN PERCAKAPAN: MODE CHAT DENGAN ANIMASI TRANSISI HALUS (animate-chat-enter) */
          <div className="max-w-3xl w-full mx-auto space-y-6 sm:space-y-7 pb-8 animate-chat-enter">
            {(messages || []).map((msg, index) => {
              if (!msg || !msg.text) return null;

              const isLatestBotMessage =
                msg.sender === "bot" && index === (messages || []).length - 1;
              const isCurrentlySpeaking = isLatestBotMessage && isLoading;

              return msg.sender === "user" ? (
                /* Gelembung Pesan User (Langsung muncul secara instan di paling atas percakapan baru) */
                <div key={msg.id} className="flex justify-end">
                  <div
                    className={`max-w-[85%] sm:max-w-[75%] rounded-3xl rounded-tr-sm px-4 sm:px-5 py-3 sm:py-3.5 text-sm sm:text-[15px] leading-relaxed shadow-sm ${
                      isDark
                        ? "bg-linear-to-b from-slate-600 to-slate-700 text-zinc-100"
                        : "bg-linear-to-b from-sky-600 to-blue-600 text-white"
                    }`}
                  >
                    <p className="whitespace-pre-wrap wrap-break-word">
                      {msg.text}
                    </p>
                  </div>
                </div>
              ) : (
                /* Balasan Karakter Maskot Bot */
                <div key={msg.id} className="flex items-start gap-2.5 sm:gap-4">
                  {/* Maskot Avatar SVG Murni dengan Animasi Berkedip & Berdenyut */}
                  <MascotCharacter
                    size="md"
                    theme={theme}
                    isSpeaking={isCurrentlySpeaking}
                    showWave={isCurrentlySpeaking}
                  />

                  {/* Isi Pesan & Tombol Salin */}
                  <div className="flex-1 min-w-0 max-w-[95%] sm:max-w-[85%] text-sm sm:text-[15px] leading-relaxed pt-0.5">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs font-semibold text-sky-500">
                        AURA-FST
                      </span>
                      {isCurrentlySpeaking && (
                        <span className="text-[11px] text-sky-500 font-medium animate-pulse">
                          • sedang berbicara...
                        </span>
                      )}
                      <span
                        className={`text-[10px] ${
                          isDark ? "text-slate-400" : "text-slate-500"
                        }`}
                      >
                        {msg.timestamp}
                      </span>
                    </div>

                    <div className="wrap-break-word">
                      <FormattedMessage content={msg.text} theme={theme} />
                    </div>

                    {/* Tombol Salin Jawaban AI */}
                    <div className="mt-2 flex items-center">
                      <button
                        type="button"
                        onClick={() => handleCopyMessage(msg.id, msg.text)}
                        title="Salin jawaban"
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-all cursor-pointer border ${
                          copiedId === msg.id
                            ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/30"
                            : isDark
                              ? "bg-slate-800/80 hover:bg-slate-700 text-slate-400 hover:text-slate-200 border-slate-700/60"
                              : "bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-800 border-slate-200"
                        }`}
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check size={12} className="text-emerald-500" />
                            <span>Tersalin!</span>
                          </>
                        ) : (
                          <>
                            <Copy size={12} />
                            <span>Salin</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Indikator AURA-FST Sedang Mengetik / Memproses Pesan */}
            {isLoading && (
              <div className="flex items-start gap-2.5 sm:gap-4">
                <MascotCharacter
                  size="md"
                  theme={theme}
                  isSpeaking={true}
                  showWave={true}
                />
                <div className="flex flex-col gap-1.5 pt-1">
                  <div className="flex items-center gap-2 text-sky-500 text-xs font-medium">
                    <span className="w-2 h-2 rounded-full bg-sky-500 animate-ping" />
                    <span>AURA-FST sedang membalas &amp; berbicara...</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-slate-400 text-sm">
                    <span className="w-2 h-2 rounded-full bg-sky-500 animate-bounce" />
                    <span className="w-2 h-2 rounded-full bg-sky-500 animate-bounce [animation-delay:150ms]" />
                    <span className="w-2 h-2 rounded-full bg-sky-500 animate-bounce [animation-delay:300ms]" />
                  </div>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>
        )}
      </main>

      {/* Tombol Floating: Scroll ke Bawah jika user sedang scroll ke atas */}
      {showScrollBottom && (
        <button
          type="button"
          onClick={() => scrollToBottom("smooth")}
          aria-label="Scroll ke pesan terbaru"
          className={`fixed bottom-28 sm:bottom-32 right-4 sm:right-10 z-30 px-3 py-2 rounded-full shadow-lg border transition-all duration-200 flex items-center gap-1.5 text-xs font-medium cursor-pointer hover:scale-105 active:scale-95 ${
            isDark
              ? "bg-slate-800/95 text-sky-400 border-slate-700 hover:bg-slate-700 shadow-slate-950/60"
              : "bg-white/95 text-sky-600 border-slate-200 hover:bg-slate-50 shadow-slate-300/60"
          }`}
        >
          <ChevronDown size={15} />
          <span className="hidden sm:inline">Pesan terbaru</span>
        </button>
      )}

      {/* Area Input Kapsul (Footer) */}
      <footer
        className={`w-full pb-3 sm:pb-4 pt-2 shrink-0 transition-colors duration-200 ${
          isSidebarOpen ? "px-3 sm:px-6" : "px-3 sm:px-6 md:pl-16 md:pr-6"
        } ${
          isDark ? "bg-slate-900/80" : "bg-slate-50/80"
        } backdrop-blur-md`}
      >
        <div className="max-w-3xl w-full mx-auto">
          {/* Banner Error UI */}
          {errorMessage && (
            <div className="mb-2.5 px-4 py-2 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-2xl flex justify-between items-center shadow-xs">
              <span>⚠️ {errorMessage}</span>
              <button
                onClick={() => setErrorMessage("")}
                className="text-rose-500 font-bold hover:text-rose-800 text-sm ml-2 cursor-pointer"
              >
                &times;
              </button>
            </div>
          )}

          {/* Banner Sisa Kuota Guest + Tombol Login */}
          {!userId && (
            <div
              className={`mb-2 px-3.5 py-1.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                guestRemaining === 0
                  ? isDark
                    ? "bg-rose-500/10 border-rose-500/30 text-rose-300"
                    : "bg-rose-50 border-rose-200 text-rose-700"
                  : guestRemaining === 1
                    ? isDark
                      ? "bg-amber-500/10 border-amber-500/30 text-amber-300"
                      : "bg-amber-50 border-amber-200 text-amber-800"
                    : isDark
                      ? "bg-slate-800/80 border-slate-700/80 text-slate-300"
                      : "bg-white border-slate-200 text-slate-600"
              }`}
            >
              <span>
                {guestRemaining > 0 ? (
                  <>
                    Mode Tamu • Sisa kuota:{" "}
                    <strong className="font-semibold">
                      {guestRemaining}/{GUEST_QUERY_LIMIT}
                    </strong>{" "}
                    pertanyaan
                  </>
                ) : (
                  "Kuota mode tamu habis (0/5). Silakan login untuk melanjutkan."
                )}
              </span>
              {onOpenAuth && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenAuth(
                      guestRemaining === 0
                        ? "Kuota 5 pertanyaan untuk mode tamu telah habis. Silakan login untuk melanjutkan percakapan."
                        : ""
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-white font-semibold text-[11px] shrink-0 cursor-pointer transition-colors"
                >
                  <LogIn size={12} />
                  <span>Login</span>
                </button>
              )}
            </div>
          )}

          {/* Tombol Opsi Cepat Horizontal Scrollable (Hanya muncul jika sudah dalam mode chat) */}
          {!isInitialWelcome && (
            <div className="mb-1">
              <QuickReplyButtons
                theme={theme}
                onSelectOption={handleSendMessage}
                isDisabled={isLoading}
              />
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            className={`relative flex flex-col border transition-all duration-200 px-4 sm:px-5 py-2 sm:py-2.5 shadow-sm ${
              isDark
                ? "bg-linear-to-b from-slate-750 to-slate-800 focus-within:bg-slate-700/90 border-slate-700 focus-within:border-sky-500/70"
                : "bg-white focus-within:bg-white border-slate-300 focus-within:border-sky-500 shadow-slate-200/50"
            } ${isMultiline || isExpanded ? "rounded-2xl" : "rounded-full"}`}
          >
            {/* Baris Utama: Textarea, Tombol Expand, & Tombol Send */}
            <div className="flex items-center gap-2 sm:gap-3">
              <textarea
                ref={textareaRef}
                rows={1}
                value={inputText}
                onChange={(e) => {
                  setInputText(e.target.value);
                  if (errorMessage) setErrorMessage("");
                }}
                onKeyDown={handleKeyDown}
                placeholder="Tanya AURA..."
                disabled={isLoading}
                className={`flex-1 bg-transparent py-1.5 text-sm focus:outline-none resize-none overflow-y-auto leading-relaxed break-all disabled:opacity-60 ${
                  isDark
                    ? "text-zinc-100 placeholder:text-slate-400"
                    : "text-slate-900 placeholder:text-slate-400"
                }`}
              />

              <div className="flex items-center gap-1.5 self-center shrink-0">
                {(showExpandBtn || isExpanded) && (
                  <button
                    type="button"
                    onClick={() => setIsExpanded((prev) => !prev)}
                    title={
                      isExpanded
                        ? "Kecilkan kotak input"
                        : "Perbesar kotak input"
                    }
                    className={`flex w-8 h-8 items-center justify-center rounded-full transition-colors cursor-pointer ${
                      isDark
                        ? "text-slate-300 hover:text-white hover:bg-slate-700"
                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                    }`}
                  >
                    {isExpanded ? (
                      <Minimize2 size={15} />
                    ) : (
                      <Maximize2 size={15} />
                    )}
                  </button>
                )}

                {/* Tombol Kirim Pesan (Ikon Send) Selalu Terlihat di Sisi Kanan */}
                <button
                  type="submit"
                  disabled={isLoading || !inputText.trim()}
                  aria-label="Kirim pesan"
                  title="Kirim pesan"
                  className={`flex items-center justify-center pr-0.5 pt-0.5 w-8 h-8 sm:w-9 sm:h-9 rounded-full transition-all shrink-0 cursor-pointer ${
                    inputText.trim() && !isLoading
                      ? "bg-linear-to-br from-sky-500 to-cyan-500 hover:from-sky-400 hover:to-cyan-400 text-white shadow-md shadow-sky-500/25 scale-100 opacity-100 hover:scale-105 active:scale-95"
                      : isDark
                        ? "opacity-0"
                        : "opacity-0"
                  }`}
                >
                  <Send size={16} />
                </button>
              </div>
            </div>
          </form>

          <p
            className={`text-[11px] sm:text-xs text-center mt-2 transition-colors ${
              isDark ? "text-slate-400/90" : "text-slate-500"
            }`}
          >
            AURA-FST dapat membuat kesalahan. Periksa kembali informasi akademik
            penting.
          </p>
        </div>
      </footer>
    </div>
  );
};

export default ChatUI;

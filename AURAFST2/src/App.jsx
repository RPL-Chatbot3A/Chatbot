
import React, { useEffect, useLayoutEffect, useState, useCallback } from "react";
import { flushSync } from "react-dom";
import ChatUI from "./components/ChatUI";
import Sidemenu from "./components/Sidemenu";
import Auth from "./components/Auth";
import { supabase } from "./config/supabase";
import KnowledgeDashboard from "./pages/admin/KnowledgeDashboard";

function App() {
  // Default sidebar: tertutup (false) di layar mobile (< 768px), terbuka (true) di layar desktop (>= 768px)
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => {
    if (typeof window !== "undefined") {
      return window.innerWidth >= 768;
    }
    return false;
  });
  const [chatSessionId, setChatSessionId] = useState(0);
  const [sidebarPrompt, setSidebarPrompt] = useState(null);
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [activeView, setActiveView] = useState("chat");
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authPromptMessage, setAuthPromptMessage] = useState("");

  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem("aura_theme") || "dark";
    } catch {
      return "dark";
    }
  });

  useLayoutEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.documentElement.classList.toggle("light", theme === "light");
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem("aura_theme", theme);
    } catch (e) {
      console.warn("Gagal menyimpan preferensi tema:", e);
    }
  }, [theme]);

  const toggleTheme = () => {
    const nextTheme = theme === "dark" ? "light" : "dark";
    const updateTheme = () => flushSync(() => setTheme(nextTheme));

    if (document.startViewTransition) {
      document.startViewTransition(updateTheme);
    } else {
      updateTheme();
    }
  };

  const [chatHistory, setChatHistory] = useState({
    conversations: [],
    isLoading: false,
    onOpen: null,
    onDelete: null,
    onNewChat: null,
  });

  const handleHistoryChange = useCallback((historyData) => {
    setChatHistory(historyData);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data, error }) => {
      if (error) {
        console.error("Gagal mengambil sesi Supabase:", error);
      }
      setSession(data?.session ?? null);
      setLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, currentSession) => {
      setSession(currentSession);
      if (currentSession) {
        setIsAuthModalOpen(false);
        setAuthPromptMessage("");
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    let active = true;

    const loadRole = async () => {
      if (!session?.user?.id) {
        setIsAdmin(false);
        setActiveView("chat");
        return;
      }

      const { data, error } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", session.user.id)
        .maybeSingle();

      if (!active) return;

      if (error) {
        console.warn("Gagal memeriksa role pengguna:", error.message);
        setIsAdmin(false);
      } else {
        setIsAdmin(data?.role === "admin");
      }
    };

    loadRole();

    return () => {
      active = false;
    };
  }, [session]);

  const handleLogout = async () => {
    const { error } = await supabase.auth.signOut();

    if (error) {
      console.error("Logout gagal:", error.message);
    }
  };

  const handleOpenAuth = useCallback((promptMsg = "") => {
    setAuthPromptMessage(typeof promptMsg === "string" ? promptMsg : "");
    setIsAuthModalOpen(true);
  }, []);

  const handleNewChat = () => {
    setSidebarPrompt(null);
    chatHistory.onNewChat?.();
    setChatSessionId((prev) => prev + 1);
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setIsSidebarOpen(false);
    }
  };

  const handleSelectPrompt = (promptText) => {
    setSidebarPrompt({ text: promptText, id: Date.now() });
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setIsSidebarOpen(false);
    }
  };

  if (loading) {
    return (
      <div
        className={`min-h-screen w-full flex items-center justify-center font-sans transition-colors duration-200 ${
          theme === "dark"
            ? "bg-slate-900 text-zinc-100"
            : "bg-slate-50 text-slate-800"
        }`}
      >
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-sky-400 border-t-transparent rounded-full animate-spin" />
          <p className={`text-sm ${theme === "dark" ? "text-slate-400" : "text-slate-500"}`}>
            Memuat AURA-FST...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`relative h-dvh w-full flex flex-row overflow-hidden font-sans transition-colors duration-200 ${
        theme === "dark" ? "bg-slate-900 text-zinc-100" : "bg-slate-50 text-slate-800"
      }`}
    >
      {/* 1. Backdrop Overlay Gelap Transparan di Layar Mobile (< md / < 768px) saat Sidebar Terbuka */}
      {isSidebarOpen && (
        <div
          role="presentation"
          onClick={() => setIsSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-[1px] md:hidden transition-opacity duration-300 cursor-pointer"
          aria-label="Tutup sidebar"
        />
      )}

      {/* 2. Sidemenu Responsif: Fixed Drawer melayang w-72 max-w-[80vw] di Mobile, Static Sidebar di Desktop */}
      <aside
        className={`h-full shrink-0 transition-transform duration-300 ease-in-out border-r z-50 ${
          theme === "dark"
            ? "bg-slate-900 border-slate-800"
            : "bg-white border-slate-200 shadow-xl md:shadow-none"
        } fixed inset-y-0 left-0 w-72 max-w-[80vw] ${
          isSidebarOpen ? "translate-x-0" : "-translate-x-full pointer-events-none"
        } md:static md:z-auto md:w-64 lg:w-72 md:translate-x-0 ${
          isSidebarOpen ? "md:block md:pointer-events-auto" : "md:hidden"
        }`}
      >
        <Sidemenu
          theme={theme}
          isSidebarOpen={isSidebarOpen}
          onCloseSidebar={() => setIsSidebarOpen(false)}
          onNewChat={handleNewChat}
          onSelectPrompt={handleSelectPrompt}
          chatHistory={chatHistory}
          onLogout={handleLogout}
          isAuthenticated={Boolean(session)}
          onOpenAuth={() => handleOpenAuth()}
          isAdmin={isAdmin}
          onOpenKnowledge={() => setActiveView("knowledge")}
          activeView={activeView}
        />
      </aside>

      {/* 3. Area ChatUI Responsif: Tetap tampil utuh dan stabil di belakang drawer */}
      <div className="flex-1 min-w-0 h-full overflow-hidden">
        {activeView === "knowledge" && isAdmin ? (
          <KnowledgeDashboard
            theme={theme}
            onBack={() => setActiveView("chat")}
          />
        ) : (
          <ChatUI
            key={chatSessionId}
            theme={theme}
            onToggleTheme={toggleTheme}
            onNewChat={handleNewChat}
            isSidebarOpen={isSidebarOpen}
            onOpenSidebar={() => setIsSidebarOpen(true)}
            onToggleSidebar={() => setIsSidebarOpen((prev) => !prev)}
            externalPrompt={sidebarPrompt}
            session={session}
            onOpenAuth={handleOpenAuth}
            onLogout={handleLogout}
            onHistoryChange={handleHistoryChange}
          />
        )}
      </div>

      {/* Modal Login Existing saat Guest memilih login atau kuota habis */}
      {!session && isAuthModalOpen && (
        <Auth
          theme={theme}
          onToggleTheme={toggleTheme}
          isModal
          onClose={() => setIsAuthModalOpen(false)}
          promptMessage={authPromptMessage}
        />
      )}
    </div>
  );
}

export default App;

import React, { useState, useEffect, useCallback } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Bot,
  Database,
  Wrench,
  Key,
  BarChart3,
  TestTube2,
  SquarePen,
  PanelLeftClose,
  PanelLeft,
  Search,
  Sparkles,
  ChevronRight,
  Sun,
  Moon,
  LogOut,
  Settings,
  Layers,
  MessageSquare,
  Trash2,
  Pin,
  Pencil,
  Check,
  LayoutGrid,
  Users,
  X,
} from "lucide-react";
import { getMockChatbots } from "@/lib/api";
import { api, getActiveWorkspaceId, setActiveWorkspaceId } from "@/lib/api/client";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { useTheme } from "@/lib/theme";
import { useAuth } from "@/lib/auth";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const MAIN_NAV = [
  { href: "/chatbots",        label: "Chatbots Builder",  icon: Bot,          isPrimary: true },
  { href: "/knowledge-bases", label: "Knowledge Bases",   icon: Database },
  { href: "/apps",            label: "Connected Apps",    icon: LayoutGrid },
  { href: "/mcp",             label: "MCP Plugins & Tools", icon: Wrench },
  { href: "/evals",           label: "RAG Evals",         icon: TestTube2 },
  { href: "/api-keys",        label: "API Keys",          icon: Key },
  { href: "/team",            label: "Team & RBAC",       icon: Users },
  { href: "/usage",           label: "Usage & Limits",    icon: BarChart3 },
];

export function Sidebar({ isCollapsed, onToggleCollapse, mobileOpen, onCloseMobile }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { theme, toggleTheme } = useTheme();
  const { user: authUser, logout } = useAuth();
  const [switchWorkspaceOpen, setSwitchWorkspaceOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [clearingChats, setClearingChats] = useState(false);
  const collapsed = isCollapsed;
  const currentUser = authUser || {
    name: "Demo User",
    email: "demo@rag-mcp.ai",
    plan: "Free",
    initials: "DU",
  };
  const userInitials = currentUser.initials || (currentUser.name ? currentUser.name.split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2) : "U");

  const [bots, setBots] = useState([]);
  const [recents, setRecents] = useState([]);
  const [loadingRecents, setLoadingRecents] = useState(false);

  const loadRecents = useCallback(async () => {
    try {
      setLoadingRecents(true);
      const data = await api.get("/conversations?limit=100");
      if (data && Array.isArray(data.items)) {
        setRecents(data.items);
      } else if (Array.isArray(data)) {
        setRecents(data);
      }
    } catch (err) {
      console.warn("Failed to load real recents:", err);
    } finally {
      setLoadingRecents(false);
    }
  }, []);

  useEffect(() => {
    getMockChatbots()
      .then((data) => {
        if (Array.isArray(data)) setBots(data);
      })
      .catch(() => {});

    loadRecents();

    const handleUpdate = (e) => {
      if (e?.detail?.source === "sidebar") return;
      if (e?.detail?.action === "delete" && e?.detail?.id) {
        setRecents((prev) => prev.filter((item) => (item.id || item._id) !== e.detail.id));
        return;
      }
      loadRecents();
    };

    window.addEventListener("rag:conversations-changed", handleUpdate);
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("rag:conversations-changed", handleUpdate);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [loadRecents]);

  const [editingId, setEditingId] = useState(null);
  const [editingTitle, setEditingTitle] = useState("");

  const handleStartEdit = (e, id, currentTitle) => {
    e.preventDefault();
    e.stopPropagation();
    setEditingId(id);
    setEditingTitle(currentTitle || "New Conversation");
  };

  const handleSaveEdit = async (e, id) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (!editingTitle || !editingTitle.trim()) {
      setEditingId(null);
      return;
    }
    const finalTitle = editingTitle.trim();
    try {
      await api.patch(`/conversations/${id}`, { title: finalTitle });
      setRecents((prev) =>
        prev.map((c) => ((c.id || c._id) === id ? { ...c, title: finalTitle } : c))
      );
      window.dispatchEvent(new CustomEvent("rag:conversations-changed"));
    } catch (err) {
      console.error("Failed to rename conversation:", err);
    } finally {
      setEditingId(null);
    }
  };

  const handleTogglePin = async (e, id, currentPinned) => {
    e.preventDefault();
    e.stopPropagation();
    const nextPinned = !currentPinned;
    try {
      await api.patch(`/conversations/${id}`, { isPinned: nextPinned });
      setRecents((prev) =>
        prev.map((c) => ((c.id || c._id) === id ? { ...c, isPinned: nextPinned } : c))
      );
      window.dispatchEvent(new CustomEvent("rag:conversations-changed"));
    } catch (err) {
      console.error("Failed to toggle pin conversation:", err);
    }
  };

  const handleDeleteRecent = async (e, id) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await api.delete(`/conversations/${id}`);
    } catch (err) {
      if (err?.status !== 404) {
        console.error("Failed to delete conversation:", err);
        alert(err?.message || "Could not delete conversation. Please try again.");
        return;
      }
    }
    setRecents((prev) => prev.filter((item) => (item.id || item._id) !== id));
    window.dispatchEvent(
      new CustomEvent("rag:conversations-changed", {
        detail: { source: "sidebar", action: "delete", id },
      })
    );
    const searchParams = new URLSearchParams(location.search);
    const currentId = searchParams.get("c") || searchParams.get("id");
    if (currentId === id) {
      window.dispatchEvent(new CustomEvent("rag:new-conversation"));
    }
  };

  const handleClearUnpinned = async () => {
    const unpinnedCount = recents.filter((r) => !r.isPinned).length;
    if (unpinnedCount === 0 || clearingChats) return;
    if (!window.confirm(`Clear all ${unpinnedCount} unpinned chat(s)? Pinned chats will be kept.`)) {
      return;
    }
    setClearingChats(true);
    try {
      const res = await api.post("/conversations/bulk-delete", { unpinnedOnly: true });
      const deletedSet = new Set(res?.deletedIds || []);
      setRecents((prev) =>
        deletedSet.size > 0 ? prev.filter((item) => !deletedSet.has(item.id || item._id)) : prev.filter((item) => item.isPinned)
      );
      window.dispatchEvent(
        new CustomEvent("rag:conversations-changed", {
          detail: { source: "sidebar", action: "bulk-delete", deletedIds: res?.deletedIds || [] },
        })
      );
      const searchParams = new URLSearchParams(location.search);
      const currentId = searchParams.get("c") || searchParams.get("id");
      if (currentId && (deletedSet.size === 0 || deletedSet.has(currentId))) {
        window.dispatchEvent(new CustomEvent("rag:new-conversation"));
      }
    } catch (err) {
      console.error("Failed to clear conversations:", err);
      alert(err?.message || "Could not clear conversations. Please try again.");
    } finally {
      setClearingChats(false);
    }
  };

  const handleLinkClick = () => {
    onCloseMobile?.();
  };

  const renderConversationItem = (item) => {
    const itemId = item.id || item._id;
    const searchParams = new URLSearchParams(location.search);
    const currentId = searchParams.get("c") || searchParams.get("id");
    const isActive = (location.pathname === "/" || location.pathname === "/chat") && currentId === itemId;
    const isEditing = editingId === itemId;

    if (isEditing) {
      return (
        <div key={itemId} className="sidebar-recent-edit-wrapper" onClick={(e) => e.stopPropagation()}>
          <input
            type="text"
            className="sidebar-recent-edit-input"
            value={editingTitle}
            autoFocus
            onChange={(e) => setEditingTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleSaveEdit(e, itemId);
              if (e.key === "Escape") setEditingId(null);
            }}
          />
          <button
            type="button"
            className="sidebar-recent-action-btn check"
            title="Save title"
            onClick={(e) => handleSaveEdit(e, itemId)}
          >
            <Check size={12} />
          </button>
          <button
            type="button"
            className="sidebar-recent-action-btn cancel"
            title="Cancel"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setEditingId(null);
            }}
          >
            <X size={12} />
          </button>
        </div>
      );
    }

    return (
      <Link
        key={itemId}
        to={`/?c=${itemId}`}
        className={`sidebar-recent-link ${isActive ? "active" : ""}`}
        title={item.title || "Untitled Conversation"}
        onClick={() => {
          handleLinkClick();
          window.dispatchEvent(new CustomEvent("rag:select-conversation", { detail: itemId }));
        }}
        onDoubleClick={(e) => handleStartEdit(e, itemId, item.title)}
      >
        <MessageSquare size={13} className="sidebar-recent-icon" />
        <span className="truncate-flex">
          {item.title || "Untitled Conversation"}
        </span>
        <div className="sidebar-recent-actions">
          <button
            type="button"
            className={`sidebar-recent-action-btn pin ${item.isPinned ? "pinned" : ""}`}
            title={item.isPinned ? "Unpin chat" : "Pin chat to top"}
            aria-label={item.isPinned ? "Unpin chat" : "Pin chat to top"}
            onClick={(e) => handleTogglePin(e, itemId, item.isPinned)}
          >
            <Pin size={11} className={item.isPinned ? "fill-current" : ""} />
          </button>
          <button
            type="button"
            className="sidebar-recent-action-btn edit"
            title="Rename chat (or double-click)"
            aria-label="Rename chat"
            onClick={(e) => handleStartEdit(e, itemId, item.title)}
          >
            <Pencil size={11} />
          </button>
          <button
            type="button"
            className="sidebar-recent-action-btn delete"
            title="Delete conversation"
            aria-label="Delete conversation"
            onClick={(e) => handleDeleteRecent(e, itemId)}
          >
            <Trash2 size={11} />
          </button>
        </div>
      </Link>
    );
  };

  return (
    <aside
      className={`sidebar ${collapsed ? "sidebar-collapsed" : "sidebar-expanded"} ${mobileOpen ? "mobile-open" : ""}`}
      aria-label="Main sidebar"
    >
      {/* Header */}
      <div className="sidebar-header">
        {!collapsed && (
          <Link
            to="/"
            className="sidebar-logo"
            onClick={() => {
              handleLinkClick();
              window.dispatchEvent(new CustomEvent("rag:new-conversation"));
            }}
          >
            <img
              src="/favicon.svg?v=2"
              alt="Rag_Mcp"
              className="sidebar-logo-icon"
              style={{ width: 24, height: 24, borderRadius: 6, objectFit: "cover", background: "transparent", padding: 0 }}
            />
            Rag_Mcp
          </Link>
        )}

        <div className={`sidebar-header-actions ${collapsed ? "collapsed" : ""}`}>
          {!collapsed && (
            <button
              type="button"
              className="sidebar-icon-btn"
              title="Search (Ctrl+K)"
              aria-label="Search navigation and chats"
              onClick={() => {
                setSearchQuery("");
                setSearchOpen(true);
              }}
            >
              <Search size={15} />
            </button>
          )}
          <button
            type="button"
            className="sidebar-icon-btn"
            onClick={onToggleCollapse}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <PanelLeft size={15} /> : <PanelLeftClose size={15} />}
          </button>
        </div>
      </div>

      {/* New Chat CTA Pill */}
      <div className="sidebar-cta">
        <Link
          to="/"
          className={`sidebar-cta-btn ${collapsed ? "centered" : ""}`}
          title="New chat"
          onClick={() => {
            handleLinkClick();
            window.dispatchEvent(new CustomEvent("rag:new-conversation"));
          }}
        >
          <div className="sidebar-cta-btn-inner">
            <SquarePen size={15} />
            {!collapsed && <span>New chat</span>}
          </div>
          {!collapsed && <span className="sidebar-kbd">⌘K</span>}
        </Link>
      </div>

      {/* Body */}
      <div className="sidebar-body">
        {/* Navigation Sections */}
        <nav className="sidebar-nav" aria-label="Primary navigation">
          {MAIN_NAV.map((item) => {
            const Icon = item.icon;
            const isActive = location.pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                to={item.href}
                className={`sidebar-nav-link ${isActive ? "active" : ""} ${collapsed ? "centered" : ""}`}
                title={collapsed ? item.label : undefined}
                aria-current={isActive ? "page" : undefined}
                onClick={handleLinkClick}
              >
                <Icon className="nav-icon" size={16} />
                {!collapsed && (
                  <>
                    <span className="truncate-flex">
                      {item.label}
                    </span>
                    {item.isPrimary && (
                      <span className="nav-badge-primary">Builder</span>
                    )}
                  </>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Custom Website Chatbots */}
        {!collapsed && (
          <div>
            <div className="sidebar-section-label">Your Website Bots</div>
            <div className="sidebar-nav">
              {bots
                .filter((b) => (b.status || "").toLowerCase() === "active")
                .map((bot) => (
                <Link
                  key={bot.id}
                  to={`/chatbots/${bot.id}`}
                  className="sidebar-recent-link"
                  title={`Open ${bot.name}`}
                  onClick={handleLinkClick}
                >
                  <span
                    className="sidebar-bot-dot"
                    style={{ "--bot-color": bot.config?.primaryColor || bot.theme?.primaryColor || "var(--accent)" }}
                  />
                  <span className="truncate-flex">
                    {bot.name}
                  </span>
                  <ChevronRight size={12} className="icon-faint" />
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Recents (Real Conversations from MongoDB) */}
        {!collapsed && (() => {
          const pinnedItems = recents.filter((item) => item.isPinned);
          const unpinnedItems = recents.filter((item) => !item.isPinned);

          return (
            <div>
              {pinnedItems.length > 0 && (
                <div style={{ marginBottom: "14px" }}>
                  <div className="sidebar-section-label" style={{ display: "flex", alignItems: "center", gap: "5px", color: "#60a5fa" }}>
                    <Pin size={11} style={{ transform: "rotate(45deg)" }} />
                    <span>Pinned ({pinnedItems.length})</span>
                  </div>
                  <div className="sidebar-nav">
                    {pinnedItems.map(renderConversationItem)}
                  </div>
                </div>
              )}

              <div className="sidebar-section-label" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingRight: 6 }}>
                <span>Recents</span>
                {unpinnedItems.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearUnpinned}
                    disabled={clearingChats}
                    title="Clear all unpinned chats"
                    style={{
                      background: "transparent",
                      border: "none",
                      color: "var(--text-muted)",
                      fontSize: 11,
                      cursor: "pointer",
                      padding: "2px 6px",
                      borderRadius: 4,
                    }}
                  >
                    {clearingChats ? "Clearing..." : "Clear"}
                  </button>
                )}
              </div>
              <div className="sidebar-nav">
                {loadingRecents && recents.length === 0 ? (
                  <div className="sidebar-empty-recents">Loading chats...</div>
                ) : unpinnedItems.length === 0 && pinnedItems.length === 0 ? (
                  <div className="sidebar-empty-recents">No recent chats</div>
                ) : (
                  unpinnedItems.map(renderConversationItem)
                )}
              </div>
            </div>
          );
        })()}
      </div>

      {/* Footer / Profile (Matches Screenshot: Priyanshu Jindal - PJ - Go) */}
      <div className="sidebar-footer">
        <DropdownMenu>
          <DropdownMenuTrigger aria-label="User profile options">
            <div
              className={`profile-pill ${collapsed ? "centered" : ""}`}
              role="button"
              tabIndex={0}
            >
              <Avatar size="sm" className="sidebar-user-avatar">
                <AvatarFallback>{userInitials}</AvatarFallback>
              </Avatar>
              {!collapsed && (
                <div className="profile-info">
                  <div className="profile-name">{currentUser.name}</div>
                  <div className="profile-meta">
                    <span className="profile-plan">{currentUser.plan || "Free"}</span>
                    <span className="profile-workspace">{currentUser.workspace || "Workspace"}</span>
                  </div>
                </div>
              )}
            </div>
          </DropdownMenuTrigger>

          <DropdownMenuContent align="left" side="top" className="sidebar-profile-menu">
            <div className="dropdown-user-header">
              <div className="dropdown-user-name">{currentUser.name}</div>
              <div className="dropdown-user-email">{currentUser.email}</div>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={toggleTheme}>
              {theme === "dark"
                ? <><Sun size={14} className="icon-muted" /> Switch to Light Mode</>
                : <><Moon size={14} className="icon-muted" /> Switch to Dark Mode</>
              }
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setSwitchWorkspaceOpen(true)}>
              <Layers size={14} className="icon-muted" /> Switch Workspace
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                navigate("/team");
                onCloseMobile?.();
              }}
            >
              <Settings size={14} className="icon-muted" /> Workspace Settings
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem danger onClick={logout}>
              <LogOut size={14} /> Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {searchOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            background: "rgba(0, 0, 0, 0.55)",
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "center",
            padding: "80px 16px 16px",
          }}
          onClick={() => setSearchOpen(false)}
        >
          <div
            style={{
              width: "100%",
              maxWidth: 480,
              background: "var(--bg-elevated, #1a1a1e)",
              border: "1px solid var(--border-subtle, #2e2e36)",
              borderRadius: 12,
              padding: 14,
              color: "var(--text-primary, #f4f4f5)",
              boxShadow: "0 16px 48px rgba(0,0,0,0.45)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, paddingBottom: 10, borderBottom: "1px solid var(--border-subtle, #2e2e36)" }}>
              <Search size={16} color="var(--text-muted, #a1a1aa)" />
              <input
                type="text"
                autoFocus
                placeholder="Search chats, chatbots, or pages..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setSearchOpen(false);
                }}
                style={{
                  flex: 1,
                  background: "transparent",
                  border: "none",
                  outline: "none",
                  color: "inherit",
                  fontSize: 14,
                }}
              />
              <button
                type="button"
                aria-label="Close search"
                onClick={() => setSearchOpen(false)}
                style={{ background: "transparent", border: "none", color: "var(--text-muted)", cursor: "pointer", padding: 4 }}
              >
                <X size={15} />
              </button>
            </div>
            <div style={{ maxHeight: 320, overflowY: "auto", marginTop: 10, display: "flex", flexDirection: "column", gap: 4 }}>
              {(() => {
                const q = searchQuery.trim().toLowerCase();
                const matchingNav = MAIN_NAV.filter((n) => !q || n.label.toLowerCase().includes(q));
                const matchingBots = bots.filter((b) => !q || (b.name || "").toLowerCase().includes(q));
                const matchingChats = recents.filter((c) => !q || (c.title || "Untitled Conversation").toLowerCase().includes(q)).slice(0, 12);
                if (matchingNav.length === 0 && matchingBots.length === 0 && matchingChats.length === 0) {
                  return <div style={{ padding: 16, textAlign: "center", fontSize: 13, color: "var(--text-muted)" }}>No matching results</div>;
                }
                return (
                  <>
                    {matchingChats.map((c) => {
                      const cId = c.id || c._id;
                      return (
                        <button
                          key={`chat-${cId}`}
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            handleLinkClick();
                            navigate(`/?c=${cId}`);
                            window.dispatchEvent(new CustomEvent("rag:select-conversation", { detail: cId }));
                          }}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 8,
                            width: "100%",
                            padding: "8px 10px",
                            borderRadius: 8,
                            border: "none",
                            background: "transparent",
                            color: "inherit",
                            cursor: "pointer",
                            textAlign: "left",
                            fontSize: 13,
                          }}
                        >
                          <MessageSquare size={14} color="var(--text-muted)" />
                          <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {c.title || "Untitled Conversation"}
                          </span>
                          <span style={{ fontSize: 11, color: "var(--text-muted)" }}>Chat</span>
                        </button>
                      );
                    })}
                    {matchingBots.map((b) => (
                      <button
                        key={`bot-${b.id}`}
                        type="button"
                        onClick={() => {
                          setSearchOpen(false);
                          handleLinkClick();
                          navigate(`/chatbots/${b.id}`);
                        }}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          width: "100%",
                          padding: "8px 10px",
                          borderRadius: 8,
                          border: "none",
                          background: "transparent",
                          color: "inherit",
                          cursor: "pointer",
                          textAlign: "left",
                          fontSize: 13,
                        }}
                      >
                        <Bot size={14} color="var(--accent)" />
                        <span style={{ flex: 1 }}>{b.name}</span>
                        <span style={{ fontSize: 11, color: "var(--text-muted)" }}>Bot</span>
                      </button>
                    ))}
                    {matchingNav.map((n) => {
                      const Icon = n.icon;
                      return (
                        <button
                          key={`nav-${n.href}`}
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            handleLinkClick();
                            navigate(n.href);
                          }}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 8,
                            width: "100%",
                            padding: "8px 10px",
                            borderRadius: 8,
                            border: "none",
                            background: "transparent",
                            color: "inherit",
                            cursor: "pointer",
                            textAlign: "left",
                            fontSize: 13,
                          }}
                        >
                          <Icon size={14} color="var(--text-muted)" />
                          <span style={{ flex: 1 }}>{n.label}</span>
                          <span style={{ fontSize: 11, color: "var(--text-muted)" }}>Page</span>
                        </button>
                      );
                    })}
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {switchWorkspaceOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            background: "rgba(0, 0, 0, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
          onClick={() => setSwitchWorkspaceOpen(false)}
        >
          <div
            style={{
              width: "100%",
              maxWidth: 420,
              background: "var(--bg-elevated, #1a1a1e)",
              border: "1px solid var(--border-subtle, #2e2e36)",
              borderRadius: 12,
              padding: 20,
              color: "var(--text-primary, #f4f4f5)",
              boxShadow: "0 16px 48px rgba(0,0,0,0.45)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 600, fontSize: 16 }}>
                <Layers size={18} />
                <span>Switch Workspace</span>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setSwitchWorkspaceOpen(false)}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "var(--text-muted, #a1a1aa)",
                  cursor: "pointer",
                  padding: 4,
                }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16 }}>
              {(() => {
                const activeId = currentUser.workspaceId || getActiveWorkspaceId();
                const list =
                  Array.isArray(currentUser.workspaces) && currentUser.workspaces.length > 0
                    ? currentUser.workspaces
                    : [{ id: activeId || "default", name: currentUser.workspace || "My Workspace", role: "OWNER" }];
                return list.map((ws) => {
                  const isActive = ws.id === activeId || (!activeId && ws.name === currentUser.workspace);
                  return (
                    <button
                      key={ws.id}
                      type="button"
                      onClick={() => {
                        if (ws.id && ws.id !== "default") {
                          setActiveWorkspaceId(ws.id);
                          setSwitchWorkspaceOpen(false);
                          window.location.href = "/";
                        } else {
                          setSwitchWorkspaceOpen(false);
                        }
                      }}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        width: "100%",
                        padding: "10px 12px",
                        borderRadius: 8,
                        border: isActive
                          ? "1px solid var(--accent-primary, #10a37f)"
                          : "1px solid var(--border-subtle, #2e2e36)",
                        background: isActive ? "rgba(16, 163, 127, 0.1)" : "transparent",
                        color: "inherit",
                        cursor: "pointer",
                        textAlign: "left",
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 500, fontSize: 14 }}>{ws.name}</div>
                        {ws.role && (
                          <div style={{ fontSize: 12, color: "var(--text-muted, #a1a1aa)" }}>
                            Role: {ws.role}
                          </div>
                        )}
                      </div>
                      {isActive && <Check size={16} color="var(--accent-primary, #10a37f)" />}
                    </button>
                  );
                });
              })()}
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <button
                type="button"
                onClick={() => {
                  setSwitchWorkspaceOpen(false);
                  navigate("/team");
                  onCloseMobile?.();
                }}
                style={{
                  background: "transparent",
                  border: "1px solid var(--border-subtle, #2e2e36)",
                  borderRadius: 8,
                  padding: "7px 12px",
                  color: "inherit",
                  fontSize: 13,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <Settings size={14} />
                Workspace Settings
              </button>
              <button
                type="button"
                onClick={() => setSwitchWorkspaceOpen(false)}
                style={{
                  background: "var(--bg-subtle, #27272a)",
                  border: "none",
                  borderRadius: 8,
                  padding: "7px 14px",
                  color: "inherit",
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}

import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Menu, X, ArrowUpRight } from "lucide-react";

const NAV_LINKS = [
  { id: "home", label: "Home" },
  { id: "features", label: "Features" },
  { id: "how-it-works", label: "How It Works" },
  { id: "integrations", label: "Integrations" },
  { id: "documentation", label: "Documentation" },
];

export function LandingNav({ isAuthenticated, activeSection, onNavigateSection }) {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 36);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const handleSectionClick = (e, id) => {
    e.preventDefault();
    setMobileOpen(false);
    if (onNavigateSection) {
      onNavigateSection(id);
    } else {
      const target = document.getElementById(id);
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <header className={`landing-nav-shell ${scrolled ? "is-scrolled" : ""}`}>
      <nav className="landing-nav" aria-label="Primary navigation">
        <a
          href="#home"
          className="landing-brand"
          onClick={(e) => handleSectionClick(e, "home")}
        >
          <img src="/favicon.svg" alt="" className="landing-brand-icon" width="22" height="22" />
          <span className="landing-brand-text">Rag_Mcp</span>
        </a>

        <div className="landing-nav-links" role="menubar">
          {NAV_LINKS.map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              role="menuitem"
              className={`landing-nav-link ${activeSection === item.id ? "is-active" : ""}`}
              onClick={(e) => handleSectionClick(e, item.id)}
            >
              {item.label}
            </a>
          ))}
        </div>

        <div className="landing-nav-actions">
          {isAuthenticated ? (
            <Link to="/chat" className="landing-btn landing-btn-primary landing-btn-sm">
              Open Workspace
              <ArrowUpRight size={14} />
            </Link>
          ) : (
            <>
              <Link to="/login" className="landing-nav-login">
                Login
              </Link>
              <Link to="/register" className="landing-btn landing-btn-primary landing-btn-sm">
                Get Started
              </Link>
            </>
          )}

          <button
            type="button"
            className="landing-mobile-toggle"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((v) => !v)}
          >
            {mobileOpen ? <X size={19} /> : <Menu size={19} />}
          </button>
        </div>
      </nav>

      {mobileOpen && (
        <div className="landing-mobile-drawer" role="dialog" aria-label="Mobile navigation">
          <div className="landing-mobile-links">
            {NAV_LINKS.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                className={`landing-mobile-link ${activeSection === item.id ? "is-active" : ""}`}
                onClick={(e) => handleSectionClick(e, item.id)}
              >
                {item.label}
              </a>
            ))}
          </div>
          <div className="landing-mobile-actions">
            {isAuthenticated ? (
              <Link
                to="/chat"
                className="landing-btn landing-btn-primary"
                onClick={() => setMobileOpen(false)}
              >
                Open Workspace
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="landing-btn landing-btn-ghost"
                  onClick={() => setMobileOpen(false)}
                >
                  Login
                </Link>
                <Link
                  to="/register"
                  className="landing-btn landing-btn-primary"
                  onClick={() => setMobileOpen(false)}
                >
                  Get Started
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

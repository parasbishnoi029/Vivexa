import { useState, useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowRight, Menu, X } from "lucide-react";
import { Logo } from "@/components/ui/Logo";

const NAV_LINKS = [
  { to: "/#workflow", label: "Live Audit" },
  { to: "/trust", label: "Trust Center" },
  { to: "/pricing", label: "Pricing" },
  { to: "/resources", label: "Docs" },
  { to: "/founders", label: "Founders" },
];

export function PublicNavbar() {
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 12);
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  return (
    <>
      <header
        className={`fixed top-0 inset-x-0 z-50 h-16 transition-colors duration-200 ${
          scrolled
            ? "bg-[#09090b]/92 backdrop-blur-md border-b border-zinc-800/80"
            : "bg-[#09090b]/60 backdrop-blur-sm border-b border-zinc-900"
        }`}
      >
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-8 px-6">
          {/* Zone 1: Brand Wordmark */}
          <Link
            to="/"
            className="inline-flex items-center shrink-0 hover:opacity-90 transition-opacity"
          >
            <Logo size="md" />
          </Link>

          {/* Zone 2: Center Text Navigation */}
          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {NAV_LINKS.map((item) => {
              const isActive = location.pathname === item.to;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`whitespace-nowrap shrink-0 transition-colors ${
                    isActive
                      ? "text-zinc-50"
                      : "text-zinc-400 hover:text-zinc-100"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          {/* Zone 3: Primary Action */}
          <div className="flex items-center gap-4 shrink-0">
            <Link
              to="/login"
              className="hidden sm:inline-flex items-center text-sm font-medium text-zinc-400 hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0"
            >
              Sign in
            </Link>

            <Link
              to="/register"
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 hover:bg-white px-3.5 py-2 text-sm font-medium text-zinc-950 transition-colors whitespace-nowrap shrink-0"
            >
              <span>Get started</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="inline-flex md:hidden items-center justify-center h-9 w-9 rounded-lg border border-zinc-800 text-zinc-300 hover:text-zinc-50 hover:bg-zinc-900 transition-colors"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Menu Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-x-0 top-16 z-40 border-b border-zinc-800 bg-[#09090b] px-6 py-5 md:hidden">
          <nav className="flex flex-col space-y-1">
            {NAV_LINKS.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className={`py-2.5 text-sm font-medium border-b border-zinc-900 ${
                  location.pathname === item.to ? "text-zinc-50" : "text-zinc-400 hover:text-zinc-50"
                }`}
              >
                {item.label}
              </Link>
            ))}
            <Link
              to="/about"
              className="py-2.5 text-sm font-medium text-zinc-400 hover:text-zinc-50 border-b border-zinc-900"
            >
              About
            </Link>
            <Link
              to="/product-tour"
              className="py-2.5 text-sm font-medium text-zinc-400 hover:text-zinc-50"
            >
              Product Tour
            </Link>
          </nav>

          <div className="mt-4 pt-4 border-t border-zinc-800 flex flex-col gap-2.5">
            <Link
              to="/login"
              className="w-full text-center py-2.5 rounded-lg border border-zinc-800 text-sm font-medium text-zinc-200 hover:bg-zinc-900"
            >
              Sign in
            </Link>
            <Link
              to="/register"
              className="w-full text-center py-2.5 rounded-lg bg-zinc-100 text-sm font-medium text-zinc-950 hover:bg-white"
            >
              Get started
            </Link>
          </div>
        </div>
      )}
    </>
  );
}

import { Link } from "react-router-dom";
import { Github, Linkedin, Mail } from "lucide-react";
import { Logo } from "@/components/ui/Logo";

export function PublicFooter() {
  return (
    <footer className="relative z-10 border-t border-zinc-800/80 bg-[#09090b] pt-14 pb-10 text-zinc-400 text-sm">
      <div className="mx-auto max-w-6xl px-6">
        <div className="grid grid-cols-2 md:grid-cols-6 gap-8 pb-12 border-b border-zinc-800/80">
          {/* Brand Column */}
          <div className="col-span-2 space-y-4">
            <Link to="/" className="inline-flex items-center">
              <Logo size="sm" />
            </Link>
            <p className="text-zinc-400 leading-relaxed max-w-xs text-sm">
              Two-step Python and AI analytics workspace for reproducible profiling, forecasting, and executive reporting.
            </p>
            <div className="flex items-center gap-2 pt-1">
              <a
                href="https://github.com/parasbishnoi029"
                target="_blank"
                rel="noreferrer"
                className="p-2 rounded-lg border border-zinc-800 text-zinc-400 hover:text-zinc-100 hover:border-zinc-700 transition-colors"
                title="GitHub"
              >
                <Github className="h-4 w-4" />
              </a>
              <a
                href="https://www.linkedin.com/in/paras029"
                target="_blank"
                rel="noreferrer"
                className="p-2 rounded-lg border border-zinc-800 text-zinc-400 hover:text-zinc-100 hover:border-zinc-700 transition-colors"
                title="LinkedIn"
              >
                <Linkedin className="h-4 w-4" />
              </a>
              <a
                href="mailto:info.vivexa@gmail.com"
                className="p-2 rounded-lg border border-zinc-800 text-zinc-400 hover:text-zinc-100 hover:border-zinc-700 transition-colors"
                title="Email"
              >
                <Mail className="h-4 w-4" />
              </a>
            </div>
          </div>

          {/* Product */}
          <div className="space-y-3">
            <h4 className="text-zinc-200 font-medium text-xs">Product</h4>
            <ul className="space-y-2 text-xs text-zinc-400">
              <li><Link to="/platform" className="hover:text-zinc-100 transition-colors">Platform</Link></li>
              <li><Link to="/product-tour" className="hover:text-zinc-100 transition-colors">Product Tour</Link></li>
              <li><Link to="/pricing" className="hover:text-zinc-100 transition-colors">Pricing</Link></li>
              <li><Link to="/resources" className="hover:text-zinc-100 transition-colors">Documentation</Link></li>
            </ul>
          </div>

          {/* Solutions */}
          <div className="space-y-3">
            <h4 className="text-zinc-200 font-medium text-xs">Solutions</h4>
            <ul className="space-y-2 text-xs text-zinc-400">
              <li><Link to="/solutions?cat=finance" className="hover:text-zinc-100 transition-colors">Finance</Link></li>
              <li><Link to="/solutions?cat=retail" className="hover:text-zinc-100 transition-colors">Retail & Commerce</Link></li>
              <li><Link to="/solutions?cat=healthcare" className="hover:text-zinc-100 transition-colors">Healthcare</Link></li>
              <li><Link to="/solutions?cat=manufacturing" className="hover:text-zinc-100 transition-colors">Operations</Link></li>
            </ul>
          </div>

          {/* Company */}
          <div className="space-y-3">
            <h4 className="text-zinc-200 font-medium text-xs">Company</h4>
            <ul className="space-y-2 text-xs text-zinc-400">
              <li><Link to="/about" className="hover:text-zinc-100 transition-colors">About</Link></li>
              <li><Link to="/founders" className="hover:text-zinc-100 transition-colors">Founders</Link></li>
              <li><Link to="/book-demo" className="hover:text-zinc-100 transition-colors">Book a Demo</Link></li>
              <li><Link to="/enterprise" className="hover:text-zinc-100 transition-colors">Security</Link></li>
            </ul>
          </div>

          {/* Legal */}
          <div className="space-y-3">
            <h4 className="text-zinc-200 font-medium text-xs">Legal</h4>
            <ul className="space-y-2 text-xs text-zinc-400">
              <li><Link to="/privacy" className="hover:text-zinc-100 transition-colors">Privacy Policy</Link></li>
              <li><Link to="/terms" className="hover:text-zinc-100 transition-colors">Terms of Service</Link></li>
            </ul>
          </div>
        </div>

        <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-500">
          <span>&copy; {new Date().getFullYear()} Vivexa. All rights reserved.</span>
          <div className="flex items-center gap-5">
            <Link to="/enterprise" className="hover:text-zinc-300 transition-colors">Security</Link>
            <Link to="/privacy" className="hover:text-zinc-300 transition-colors">Privacy</Link>
            <Link to="/terms" className="hover:text-zinc-300 transition-colors">Terms</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}

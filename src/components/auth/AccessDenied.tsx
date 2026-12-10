import { ShieldAlert, ArrowLeft, Home } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Link } from 'react-router-dom';

interface AccessDeniedProps {
  title?: string;
  message?: string;
  requiredRole?: string;
}

export function AccessDenied({
  title = "403 - Access Restricted",
  message = "You do not have permission to access this resource. Please contact your workspace administrator.",
  requiredRole = "Admin"
}: AccessDeniedProps) {
  return (
    <div className="min-h-[70vh] flex flex-col items-center justify-center p-6 text-center">
      <div className="h-16 w-16 rounded-2xl bg-red-500/10 border border-red-500/20 flex items-center justify-center text-red-400 mb-4 shadow-lg">
        <ShieldAlert className="h-8 w-8" />
      </div>
      <h1 className="text-2xl font-extrabold text-zinc-50 tracking-tight">{title}</h1>
      <p className="text-sm text-zinc-400 max-w-md mt-2">{message}</p>
      
      <div className="mt-4 px-3 py-1.5 rounded-full bg-[#111114] border border-zinc-800 text-xs text-zinc-300 font-mono">
        Required Privilege Level: <span className="text-amber-400 font-bold">{requiredRole}</span>
      </div>

      <div className="flex items-center gap-3 mt-6">
        <Link to="/workspace">
          <Button className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-semibold text-xs">
            <Home className="h-4 w-4 mr-1.5" /> Return to Workspace
          </Button>
        </Link>
        <Button variant="outline" onClick={() => window.history.back()} className="border-zinc-800 text-zinc-300 hover:bg-zinc-800 text-xs">
          <ArrowLeft className="h-4 w-4 mr-1.5" /> Go Back
        </Button>
      </div>
    </div>
  );
}

import { useNavigate } from "react-router-dom";
import { AlertCircle, ArrowLeft, Home, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { AppBackground } from "@/components/layout/AppBackground";

export default function NotFound() {
  const navigate = useNavigate();

  return (
    <AppBackground centered={true}>
      <div className="min-h-screen w-full flex items-center justify-center p-4 relative z-10">
        <Card className="max-w-md w-full bg-[#111114] border-zinc-800 shadow-2xl backdrop-blur-xl">
          <CardContent className="pt-8 pb-8 px-6 flex flex-col items-center text-center">
            <div className="h-16 w-16 rounded-2xl bg-zinc-900 border border-zinc-700 flex items-center justify-center mb-6 text-zinc-200">
              <Search className="h-8 w-8" />
            </div>

            <span className="px-3 py-1 rounded-full text-xs font-semibold bg-zinc-900 text-zinc-200 border border-zinc-700 mb-3">
              404 - Page Not Found
            </span>

            <h1 className="text-2xl font-bold text-zinc-50 mb-2">
              Lost in the workspace?
            </h1>

            <p className="text-sm text-zinc-400 mb-6">
              The page or resource you are looking for does not exist or has been moved to another location.
            </p>

            <div className="flex flex-col sm:flex-row items-center gap-3 w-full">
              <Button
                variant="outline"
                onClick={() => navigate(-1)}
                className="w-full bg-zinc-800 border-zinc-700 text-zinc-300 hover:text-zinc-50 hover:bg-zinc-700"
              >
                <ArrowLeft className="mr-2 h-4 w-4" />
                Go Back
              </Button>
              <Button
                onClick={() => navigate("/workspace")}
                className="w-full bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-medium"
              >
                <Home className="mr-2 h-4 w-4" />
                Workspace Home
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </AppBackground>
  );
}

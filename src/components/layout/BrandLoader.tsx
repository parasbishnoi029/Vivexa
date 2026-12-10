import { Logo } from "@/components/ui/Logo";

export function BrandLoader() {
  return (
    <div className="w-full min-h-[75vh] flex flex-col items-center justify-center bg-[#09090b] text-zinc-100">
      <div className="flex flex-col items-center gap-5">
        <Logo size="md" />
        <div className="w-40 h-0.5 bg-zinc-800 rounded-full overflow-hidden">
          <div className="h-full w-1/2 bg-zinc-200 animate-pulse rounded-full" />
        </div>
        <p className="text-xs text-zinc-500">Loading workspace...</p>
      </div>
    </div>
  );
}

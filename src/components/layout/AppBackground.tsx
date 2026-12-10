import React from 'react';

export const AppBackground = React.memo(function AppBackground({
  children,
  centered = true,
}: {
  children: React.ReactNode;
  centered?: boolean;
}) {
  return (
    <div
      className={`relative min-h-screen w-full bg-[#09090b] text-zinc-100 selection:bg-blue-500/25 ${
        centered ? 'flex items-center justify-center' : ''
      }`}
    >
      <div
        className={`relative z-10 w-full h-full ${
          centered ? 'flex flex-col items-center justify-center min-h-screen px-4 py-12' : ''
        }`}
      >
        <div className={centered ? 'w-full flex justify-center flex-col items-center' : 'w-full h-full'}>
          {children}
        </div>
      </div>
    </div>
  );
});

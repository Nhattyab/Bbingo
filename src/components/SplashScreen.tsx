import React from 'react';
import { Trophy } from 'lucide-react';

export const SplashScreen: React.FC = () => {
  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center text-[#334155] select-none antialiased p-6">
      <div className="w-16 h-16 rounded-2xl bg-[#172554] shadow-[var(--shadow-sm)] flex items-center justify-center text-[#14B8A6] mb-5">
        <Trophy className="w-8 h-8" aria-hidden="true" />
      </div>
      <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0F172A] text-center">
        MY Bingo
      </h1>
      <p className="text-xs sm:text-sm text-[#64748B] font-medium mt-1">
        75-Ball Championship Platform
      </p>
      <div className="w-40 h-1.5 bg-[#E2E8F0] rounded-full mt-6 overflow-hidden">
        <div className="w-2/3 h-full bg-[#7C3AED] rounded-full" />
      </div>
    </div>
  );
};

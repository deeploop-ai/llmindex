import { Route, Routes } from 'react-router';
import { AppSidebar } from '@/components/AppSidebar';
import { LanguageToggle } from '@/lib/language';
import { ThemeToggle } from '@/lib/theme';
import { Toaster } from '@/components/ui/sonner';
import { Home } from '@/pages/Home';
import { Chat } from '@/pages/Chat';
import { Pages } from '@/pages/Pages';
import { PageView } from '@/pages/PageView';
import { Graph } from '@/pages/Graph';
import { Ingest } from '@/pages/Ingest';
import { Lint } from '@/pages/Lint';
import { Settings } from '@/pages/Settings';

export function App() {
  return (
    <div className="ambient flex h-screen w-screen overflow-hidden">
      <AppSidebar />
      <main className="relative min-w-0 flex-1 overflow-hidden">
        <div className="absolute right-3 top-3 z-40 flex items-center gap-1 rounded-full border border-border bg-background/70 p-1 shadow-sm backdrop-blur-xl">
          <ThemeToggle />
          <LanguageToggle />
        </div>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/chat/:id" element={<Chat />} />
          <Route path="/pages" element={<Pages />} />
          <Route path="/pages/*" element={<PageView />} />
          <Route path="/graph" element={<Graph />} />
          <Route path="/ingest" element={<Ingest />} />
          <Route path="/lint" element={<Lint />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </main>
      <Toaster position="bottom-right" />
    </div>
  );
}

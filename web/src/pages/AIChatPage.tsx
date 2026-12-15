import { AIChat } from '../components/AIChat';

export function AIChatPage() {
  return (
    <main className="max-w-3xl mx-auto px-4 py-8">
      <header className="mb-6">
        <h1 className="text-2xl font-bold text-white">AI Assistant</h1>
        <p className="text-slate-400 mt-1">
          Ask about markets, ICT/SMC concepts, or how to use Arcametra.
        </p>
      </header>
      <div className="h-[600px]">
        <AIChat />
      </div>
    </main>
  );
}
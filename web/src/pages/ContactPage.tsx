import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Mail, MessageCircle, Send, ArrowLeft } from 'lucide-react';
import { webEnv } from '../config/env';
import { Button, Card, Input, Textarea } from '../components/ui';

export function ContactPage() {
  const [sending, setSending] = useState(false);
  const [submitStatus, setSubmitStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setSubmitStatus('idle');
    setSubmitMessage(null);

    try {
      const res = await fetch(`${webEnv.apiUrl}/api/contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, message }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };

      if (!res.ok) {
        setSubmitStatus('error');
        setSubmitMessage(data.error || `Request failed (${res.status})`);
        return;
      }

      setSubmitStatus('success');
      setSubmitMessage(data.message || 'Message sent successfully.');
      setEmail('');
      setMessage('');
    } catch (err) {
      setSubmitStatus('error');
      setSubmitMessage(
        err instanceof Error ? err.message : 'Failed to send message. Please try again.',
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col neon-mesh-bg">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-dark-surface/95 backdrop-blur-md border-b border-dark-outline-variant">
        <div className="max-w-7xl mx-auto px-gutter-md md:px-page-margin h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-gutter-sm">
            <span className="neon-border-wrap rounded-DEFAULT">
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">candlestick_chart</span>
              </span>
            </span>
            <span className="font-headline text-title-md text-dark-on-surface">Arcametra</span>
          </Link>

          <nav className="flex items-center gap-gutter-lg font-label text-label-lg text-dark-on-surface-variant hidden lg:flex">
            <Link to="/workspace" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Workspace</Link>
            <Link to="/plans" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Plans</Link>
            <Link to="/profile" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Profile</Link>
            <Link to="/admin" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Admin</Link>
            <Link to="/contact" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Contact</Link>
          </nav>

          <div className="flex items-center gap-gutter-md">
            <span className="font-mono text-label-sm text-dark-on-surface-variant hidden sm:block">
              Not signed in
            </span>
            <Link to="/login" className="neon-gradient-btn px-5 py-2 rounded-full text-dark-on-primary font-label text-label-lg">Get started</Link>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto px-gutter-md md:px-page-margin py-gutter-lg flex flex-col gap-gutter-lg">
        {/* Page Header */}
        <div className="flex items-center justify-between gap-gutter-md">
          <div className="flex items-center gap-gutter-sm">
            <span className="neon-border-wrap rounded-DEFAULT">
              <span className="inline-flex items-center justify-center w-10 h-10 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">mail</span>
              </span>
            </span>
            <div>
              <h1 className="font-headline text-headline-lg text-dark-on-surface">Contact Us</h1>
              <p className="font-body text-body-sm text-dark-on-surface-variant">Have a question, feature request, or need support? Send us a message.</p>
            </div>
          </div>
          <Link to="/" className="inline-flex items-center gap-gutter-xs font-label text-label-sm text-dark-primary hover:underline transition-colors duration-state-change ease-state-change">
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">arrow_back</span>
            Home
          </Link>
        </div>

        {/* Contact Form */}
        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6">
            <form onSubmit={handleSubmit} className="space-y-gutter-lg">
              <Input
                type="email"
                label="Your email address"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={sending}
                required
                autoComplete="email"
              />

              <Textarea
                label="Message"
                placeholder="Tell us what you need..."
                rows={5}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                disabled={sending}
                required
                autoComplete="off"
              />

              <Button type="submit" fullWidth size="lg" className="flex items-center justify-center gap-gutter-sm" disabled={sending}>
                <Send className="w-4 h-4" aria-hidden="true" />
                {sending ? 'Sending...' : 'Send Message'}
              </Button>
            </form>

            <div className="pt-gutter-lg border-t border-dark-outline-variant">
              {submitStatus === 'success' && (
                <div className="p-4 rounded-lg bg-dark-secondary/15 text-dark-secondary border border-dark-secondary/40">
                  <div className="flex items-center gap-gutter-sm">
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">check_circle</span>
                    <p className="font-body text-body-sm">Message sent</p>
                  </div>
                  <p className="font-body text-body-xs text-dark-on-surface-variant mt-gutter-xs">{submitMessage}</p>
                </div>
              )}
              {submitStatus === 'error' && (
                <div className="p-4 rounded-lg bg-dark-error/15 text-dark-error border border-dark-error/40">
                  <div className="flex items-center gap-gutter-sm">
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">error</span>
                    <p className="font-body text-body-sm">Send failed</p>
                  </div>
                  <p className="font-body text-body-xs text-dark-on-surface-variant mt-gutter-xs">{submitMessage}</p>
                </div>
              )}
            </div>

            <p className="font-body text-body-sm text-dark-on-surface-variant text-center mt-gutter-md">
              Messages are forwarded to our team via Telegram. We do not share your email with third parties.
            </p>
          </div>
        </Card>
      </main>
    </div>
  );
}
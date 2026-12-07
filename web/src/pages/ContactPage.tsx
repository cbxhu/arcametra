import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, MessageCircle, Send, ArrowLeft } from 'lucide-react';
import { webEnv } from '../config/env';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Separator,
  Textarea,
} from '../components/ui';

export function ContactPage() {
  const [sending, setSending] = useState(false);
  const [submitStatus, setSubmitStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');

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
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24 relative">
      <div className="absolute top-0 left-1/3 w-72 h-72 bg-blue-500/10 rounded-full blur-3xl -z-10 animate-pulse" />
      <div className="absolute bottom-0 right-1/3 w-64 h-64 bg-purple-500/10 rounded-full blur-3xl -z-10 animate-pulse" style={{ animationDelay: '2s' }} />

      <Card variant="glow">
        <CardHeader className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-accent via-purple-500 to-blue-500 flex items-center justify-center shadow-lg shadow-accent/30">
            <Mail className="w-5 h-5 text-slate-900" />
          </div>
          <div>
            <CardTitle className="text-xl text-gradient">Contact Us</CardTitle>
            <CardDescription>Have a question, feature request, or need support? Send us a message.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="pt-0 space-y-6">
          <div className="flex items-center justify-between">
            <Link to="/about" className="text-accent hover:underline text-sm flex items-center gap-1">
              <ArrowLeft className="w-4 h-4" /> Back to About
            </Link>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-muted shrink-0" />
                <Label htmlFor="email">Your email address</Label>
              </div>
              <Input
                id="email"
                type="email"
                required
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={sending}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-muted shrink-0" />
                <Label htmlFor="message">Message</Label>
              </div>
              <Textarea
                id="message"
                required
                autoComplete="off"
                placeholder="Tell us what you need..."
                rows={5}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                disabled={sending}
              />
            </div>

            <Button
              type="submit"
              disabled={sending}
              className="w-full btn-primary"
            >
              <Send className="w-4 h-4 mr-2" />
              {sending ? 'Sending...' : 'Send Message'}
            </Button>
          </form>

          <Separator variant="gradient" className="my-1" />

          {submitStatus === 'success' && (
            <div className="flex items-center gap-3 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
              <CheckMark className="w-5 h-5 text-emerald-400 shrink-0" />
              <div>
                <p className="text-emerald-400 text-sm font-medium">✅ Message sent</p>
                <p className="text-muted text-xs">{submitMessage}</p>
              </div>
            </div>
          )}
          {submitStatus === 'error' && (
            <div className="flex items-center gap-3 p-4 rounded-xl bg-red-500/10 border border-red-500/20">
              <AlertMark className="w-5 h-5 text-red-400 shrink-0" />
              <div>
                <p className="text-red-400 text-sm font-medium">❌ Send failed</p>
                <p className="text-muted text-xs">{submitMessage}</p>
              </div>
            </div>
          )}

          <p className="text-muted text-sm text-center">
            Messages are forwarded to our team via Telegram. We do not share your email with third parties.
          </p>
        </CardContent>
      </Card>
    </section>
  );
}

function CheckMark({ className }: { className?: string }) {
  return <svg className={className} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" /></svg>;
}

function AlertMark({ className }: { className?: string }) {
  return <svg className={className} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.859-3.228l-3.078-7.457c-.613-1.485-2.418-2.288-4.12-2.288q-0.758 0-1.444 0.236c-1.751 0.511-2.857 1.787-2.857 3.228z" /></svg>;
}

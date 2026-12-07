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
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24">
      <Card>
        <CardHeader className="flex items-center gap-3">
          <Mail className="w-6 h-6 text-accent" />
          <div>
            <CardTitle className="text-xl">Contact Us</CardTitle>
            <CardDescription>
              Have a question, feature request, or need support? Send us a message.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex items-center justify-between pt-0">
          <Link to="/about" className="text-accent hover:underline text-sm flex items-center gap-1">
            <ArrowLeft className="w-4 h-4" /> Back to About
          </Link>
        </CardContent>
        <CardContent className="pt-0 space-y-6">
          <form onSubmit={handleSubmit} className="space-y-4">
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
            >
              <Send className="w-4 h-4 mr-2" />
              {sending ? 'Sending...' : 'Send Message'}
            </Button>
          </form>

          <Separator />

          {submitStatus === 'success' && (
            <div className="bg-green-500/10 border border-green-500/20 rounded-md p-4">
              <p className="text-green-400 text-sm">✅ {submitMessage}</p>
            </div>
          )}
          {submitStatus === 'error' && (
            <div className="bg-red-500/10 border border-red-500/20 rounded-md p-4">
              <p className="text-red-400 text-sm">❌ {submitMessage}</p>
            </div>
          )}

          <p className="text-muted text-sm text-center">
            Messages are forwarded to our team via Telegram. We do not share your email with third
            parties.
          </p>
        </CardContent>
      </Card>
    </section>
  );
}

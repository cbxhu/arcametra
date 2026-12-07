import { useState } from 'react';
import { Link } from 'react-router-dom';
import { webEnv } from '../config/env';

interface ContactPageProps {}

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
    <section className="page-contact card stack">
      <div className="row-between">
        <div>
          <h1>Contact Us</h1>
          <p className="muted-sm">
            Have a question, feature request, or need support? Send us a message.
          </p>
        </div>
        <Link to="/analysis" className="btn btn-secondary">
          ← Back to Analysis
        </Link>
      </div>

      <div className="status-box">
        <h2 className="section-title">Send a Message</h2>
        <form onSubmit={handleSubmit} className="stack">
          <label className="field">
            <span>Your email address</span>
            <input
              type="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={sending}
            />
          </label>
          <label className="field">
            <span>Message</span>
            <textarea
              required
              autoComplete="off"
              placeholder="Tell us what you need..."
              rows={5}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              disabled={sending}
            />
          </label>
          <button
            type="submit"
            className="btn full-width"
            disabled={sending}
          >
            {sending ? 'Sending...' : 'Send Message'}
          </button>
        </form>

        {submitStatus === 'success' && (
          <p className="success-text">
            ✅ {submitMessage}
          </p>
        )}
        {submitStatus === 'error' && (
          <p className="error-text">
            ❌ {submitMessage}
          </p>
        )}

        <p className="muted-sm">
          Messages are forwarded to our team via Telegram. We do not share your email with third
          parties.
        </p>
      </div>
    </section>
  );
}

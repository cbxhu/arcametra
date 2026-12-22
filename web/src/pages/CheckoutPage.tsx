import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useAuthContext } from '../App';
import { Head } from '../components/Head';
import { Button } from '../components/ui';
import { CryptoCheckout } from '../components/CryptoCheckout';

export function CheckoutPage() {
  const { me, handleSignOut } = useAuthContext();
  if (!me) throw new Error('CheckoutPage requires authenticated user');

  return (
    <div className="min-h-screen flex flex-col neon-mesh-bg">
      <Head
        title="Secure Checkout"
        description="Complete your Arcametra subscription payment using USDT."
        path="/checkout"
        noIndex
      />
      <header className="sticky top-0 z-30 bg-dark-surface/95 backdrop-blur-md border-b border-dark-outline-variant">
        <div className="max-w-7xl mx-auto px-gutter-md md:px-page-margin h-16 flex items-center justify-between">
          <Link to="/analysis" className="font-headline text-title-md text-dark-on-surface">Arcametra</Link>
          <div className="flex items-center gap-gutter-md">
            <span className="font-mono text-label-sm text-dark-on-surface-variant hidden sm:block">
              {me.profile?.email ?? 'Signed in'}
            </span>
            <Button variant="secondary" size="sm" onClick={() => void handleSignOut()}>
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">logout</span>
              Sign out
            </Button>
          </div>
        </div>
      </header>
      <main className="flex-1 max-w-3xl w-full mx-auto px-gutter-md md:px-page-margin py-gutter-lg flex flex-col gap-gutter-lg">
        <div className="flex items-center justify-between gap-gutter-md">
          <div>
            <p className="font-label text-label-sm uppercase tracking-[0.2em] text-dark-primary">Subscription</p>
            <h1 className="mt-1 font-headline text-headline-lg text-dark-on-surface">Secure Checkout</h1>
            <p className="mt-1 font-body text-body-sm text-dark-on-surface-variant">Review the plan, choose a network and verify your USDT transfer.</p>
          </div>
          <Link to="/plans" className="inline-flex items-center gap-gutter-xs font-label text-label-sm text-dark-primary hover:underline">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Plans
          </Link>
        </div>
        <CryptoCheckout />
        <p className="text-center font-body text-body-xs text-dark-on-surface-variant">
          Payments are verified against the selected blockchain. Arcametra never asks for your wallet seed phrase or private key.
        </p>
      </main>
    </div>
  );
}

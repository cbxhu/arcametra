import { Link } from 'react-router-dom';
import { Head } from '../components/Head';
import { Button, Card } from '../components/ui';

export function NotFoundPage() {
  return (
    <>
      <Head
        title="Page not found"
        description="The page you are looking for does not exist."
        path="/404"
        noIndex={true}
      />
      <div className="min-h-screen flex items-center justify-center px-gutter-md md:px-page-margin py-section">
        <Card variant="elevated" className="neon-card-glow-sm text-center max-w-md w-full">
          <div className="p-8 md:p-12">
            <div className="font-display text-[72px] md:text-[96px] text-dark-primary/30 mb-gutter-md">404</div>
            <h1 className="font-headline text-headline-lg text-dark-on-surface mb-gutter-sm">Page not found</h1>
            <p className="font-body text-body-md text-dark-on-surface-variant mb-gutter-xl">
              The page you are looking for does not exist or has been moved.
            </p>
            <Link to="/">
              <Button variant="secondary" size="default">
                Back to home
              </Button>
            </Link>
          </div>
        </Card>
      </div>
    </>
  );
}
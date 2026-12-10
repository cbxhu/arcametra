import { ArrowLeft, Image as ImageIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuthContext } from '../App';
import { ScreenshotAnalyzer } from '../components/ScreenshotAnalyzer';
import { ErrorBoundary } from '../components/ErrorBoundary';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '../components/ui';

export function ScreenshotAnalysisPage() {
  const { session, handleSignOut } = useAuthContext();
  const accessToken = session?.access_token ?? '';

  return (
    <ErrorBoundary>
      <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24 relative">
        <div className="absolute inset-0 -z-10 radial-gradient [background-image:radial-gradient(circle_at_50%_0%_rgba(56,189,248,0.04)_0%_,transparent_50%)] pointer-events-none" />

        <Card variant="glass">
          <CardHeader className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="flex items-center gap-3">
              <Link to="/analysis">
                <Button variant="outline" size="sm">
                  <ArrowLeft className="w-3 h-3" /> Back to Analysis
                </Button>
              </Link>
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-accent via-purple-500 to-blue-500 flex items-center justify-center shadow-lg shadow-accent/30">
                <ImageIcon className="w-5 h-5 text-slate-900" />
              </div>
              <div>
                <CardTitle className="text-xl text-gradient">Chart Screenshot Analysis</CardTitle>
                <CardDescription>
                  Upload a screenshot of any trading chart (crypto, gold, forex,
                  stocks, indices), calibrate the price axis, and ICT/SMC levels
                  are drawn directly on your image.
                </CardDescription>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={() => void handleSignOut()}>
              Sign out
            </Button>
          </CardHeader>

          <CardContent className="space-y-6">
            <ScreenshotAnalyzer accessToken={accessToken} />
          </CardContent>
        </Card>
      </section>
    </ErrorBoundary>
  );
}

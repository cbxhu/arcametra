import { Link } from 'react-router-dom';
import { Newspaper, Calendar, ArrowLeft, AlertTriangle } from 'lucide-react';
import { useAuthContext } from '../App';
import { NewsPanel } from '../components/NewsPanel';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui';

export function NewsPage() {
  const { session, me } = useAuthContext();
  const accessToken = session?.access_token ?? '';
  if (!me) throw new Error('NewsPage requires authenticated user');

  return (
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24">
      <Card>
        <CardHeader className="flex items-center gap-3">
          <Newspaper className="w-6 h-6 text-accent" />
          <div>
            <CardTitle className="text-xl">Market News</CardTitle>
            <CardDescription>
              Economic calendar events and market headlines from free RSS sources.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex items-center justify-between pt-0">
          <AlertTriangle className="w-4 h-4 text-muted shrink-0" />
          <Link to="/analysis" className="text-accent hover:underline text-sm flex items-center gap-1">
            <ArrowLeft className="w-4 h-4" /> Back to Analysis
          </Link>
        </CardContent>
        <CardContent className="pt-0">
          <NewsPanel accessToken={accessToken} />
        </CardContent>
      </Card>
    </section>
  );
}

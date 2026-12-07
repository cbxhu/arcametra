import { Link } from 'react-router-dom';
import { useAuthContext } from '../App';
import { NewsPanel } from '../components/NewsPanel';

export function NewsPage() {
  const { session, me } = useAuthContext();
  const accessToken = session?.access_token ?? '';
  if (!me) throw new Error('NewsPage requires authenticated user');

  return (
    <section className="page-news card stack">
      <div className="row-between">
        <div>
          <h1>Market News</h1>
          <p className="muted-sm">
            Economic calendar events and market headlines from free RSS sources.
          </p>
        </div>
        <Link to="/analysis" className="btn btn-secondary">
          ← Back to Analysis
        </Link>
      </div>

      <NewsPanel accessToken={accessToken} />
    </section>
  );
}

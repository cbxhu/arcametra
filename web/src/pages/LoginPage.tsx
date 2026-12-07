import { Link } from 'react-router-dom';
import { ShieldCheck, Terminal } from 'lucide-react';
import { AuthCard } from '../components/AuthCard';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../components/ui/card';

export function LoginPage() {
  return (
    <section className="page-container flex flex-col items-center justify-center min-h-screen pt-16 pb-24">
      <Card className="w-full max-w-md p-8">
        <CardHeader className="text-center space-y-2">
          <div className="flex items-center justify-center gap-2 mb-2">
            <ShieldCheck className="w-8 h-8 text-accent" />
            <CardTitle className="text-2xl">Arcametra</CardTitle>
          </div>
          <CardDescription>
            Sign in to access ICT/SMC market analysis, charts, and your account.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <AuthCard />
        </CardContent>
        <CardFooter className="pt-6 text-center border-t border-border">
          <CardDescription className="text-sm">
            <Terminal className="w-4 h-4 inline mr-1 text-muted" /> New accounts start on the Free plan with 5 analyses per month.
          </CardDescription>
        </CardFooter>
      </Card>
    </section>
  );
}

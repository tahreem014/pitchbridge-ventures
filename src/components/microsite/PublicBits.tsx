import { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { LucideIcon } from "lucide-react";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";

// Pieces shared by the public microsites: the entrepreneur's page and the company page.

export const Section = ({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) => (
  <Card className="glass-card p-6 md:p-7">
    <h2 className="font-display font-semibold text-lg flex items-center gap-2.5">
      <span className="h-8 w-8 rounded-lg bg-gradient-primary flex items-center justify-center flex-shrink-0">
        <Icon className="h-4 w-4 text-white" />
      </span>
      {title}
    </h2>
    <div className="mt-5">{children}</div>
  </Card>
);

export const PublicHeader = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  return (
    <header className="border-b border-border bg-card/80 backdrop-blur sticky top-0 z-30">
      <div className="container mx-auto flex items-center justify-between py-4">
        <Logo />
        <nav className="hidden md:flex items-center gap-6 text-sm">
          <Link to="/explore" className="text-muted-foreground hover:text-foreground">Explore</Link>
          <Link to="/about" className="text-muted-foreground hover:text-foreground">About</Link>
          <Link to="/pricing" className="text-muted-foreground hover:text-foreground">Pricing</Link>
        </nav>
        <Button onClick={() => navigate(user ? "/app" : "/auth")} className="bg-gradient-primary">{user ? "Dashboard" : "Sign in"}</Button>
      </div>
    </header>
  );
};

export const PageSkeleton = () => (
  <div className="min-h-screen bg-background">
    <PublicHeader />
    <div className="hero-bg h-64 animate-pulse" />
    <div className="container mx-auto py-10 grid lg:grid-cols-3 gap-6">
      <div className="lg:col-span-2 space-y-6">{[0, 1].map(i => <div key={i} className="h-56 glass-card rounded-2xl animate-pulse" />)}</div>
      <div className="h-56 glass-card rounded-2xl animate-pulse" />
    </div>
  </div>
);

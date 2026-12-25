// Error boundary: when a page fails to render (or a lazy chunk fails to load),
// show a message and a reload button instead of a blank screen.
import { Component, type ReactNode } from 'react';
import { RotateCw, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { kamusAktif } from '@/i18n';

export class BatasGalat extends Component<{ children: ReactNode; kunci?: string; /** error is not shown (for overlays such as the palette) */ diam?: boolean }, { galat: Error | null }> {
  state = { galat: null as Error | null };
  static getDerivedStateFromError(galat: Error) { return { galat }; }
  componentDidUpdate(sebelum: { kunci?: string }) {
    // Navigating clears the error so other pages can still be opened.
    if (this.state.galat && sebelum.kunci !== this.props.kunci) this.setState({ galat: null });
  }
  render() {
    if (!this.state.galat) return this.props.children;
    if (this.props.diam) return null;
    const t = kamusAktif().shell.galatHalaman;
    const modul = /dynamically imported module|Importing a module script failed|Failed to fetch/i.test(this.state.galat.message);
    return <div role="alert" className="mx-auto grid max-w-md justify-items-center gap-3 rounded-xl border bg-card p-8 text-center shadow-xs">
      <span className="grid size-12 place-items-center rounded-full bg-danger-soft text-destructive"><TriangleAlert className="size-6" /></span>
      <h2 className="text-lg font-semibold">{modul ? t.versiBaru : t.gagal}</h2>
      <p className="text-sm text-muted-foreground">{modul ? t.ketVersiBaru : t.ketGagal}</p>
      <Button onClick={() => window.location.reload()}><RotateCw />{t.muatUlang}</Button>
    </div>;
  }
}

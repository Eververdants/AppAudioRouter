/**
 * The window's sky.
 *
 * The planet is the horizon; the blobs are the weather. Glass only reads as
 * glass when there is something behind it to smear, so the plane carries three
 * large, slow colour fields — two teal, one faint amber — that sit behind every
 * panel and give backdrop-filter real work. The planet rim crosses the
 * top-right corner. Nothing animates, nothing is interactive.
 *
 * Dark theme only: the light palette is paper, and paper has no sky.
 */
export function AuroraSky() {
  return (
    <div className="aar-sky" aria-hidden="true">
      <div className="aar-sky__wash" />
      <div className="aar-sky__haze" />
      <div className="aar-sky__blob aar-sky__blob--cyan" />
      <div className="aar-sky__blob aar-sky__blob--amber" />
      <div className="aar-sky__blob aar-sky__blob--deep" />
      <div className="aar-sky__halo" />
      <div className="aar-sky__planet" />
      <div className="aar-sky__rim" />
      <div className="aar-sky__arc-soft" />
      <div className="aar-sky__arc" />
      <div className="aar-sky__bloom" />
      <div className="aar-sky__grain" />
    </div>
  );
}

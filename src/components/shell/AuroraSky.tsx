/**
 * The window's sky.
 *
 * One planet whose rim crosses the top-right corner, painted in four CSS
 * layers: the wash (the atmosphere), the body (a dark disc), the rim (a conic
 * slice masked to a 1px ring) and its bloom. Nothing here animates and nothing
 * here is interactive — it exists so the glass panels have something to
 * refract, and so the window has a horizon instead of a flat fill.
 *
 * Dark theme only: the light palette is paper, and paper has no sky.
 */
export function AuroraSky() {
  return (
    <div className="aar-sky" aria-hidden="true">
      <div className="aar-sky__wash" />
      <div className="aar-sky__planet" />
      <div className="aar-sky__arc-soft" />
      <div className="aar-sky__arc" />
      <div className="aar-sky__grain" />
    </div>
  );
}

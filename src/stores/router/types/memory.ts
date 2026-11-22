import type { RememberedRouteEntry, RouteRule } from '@/lib/types';

/** The route memory, and the switch that decides whether an apply writes it. */
export interface MemoryState {
  /** Whether a route is written to the memory as it is applied, and restored
   * from it when the program plays again. */
  autoRemember: boolean;
  /** Routes the backend remembers, one entry per executable name. */
  rememberedRoutes: RememberedRouteEntry[];
  /** The stored routing rules, in creation order — the family-wide layer the
   * route memory outranks. Matched in the backend (the image path never
   * leaves Rust); the session payload carries the matched rule's id. */
  routeRules: RouteRule[];
  /** Programs whose current route was applied by a rule (lowercased exe name
   * -> rule id). Derived evidence for the stage's layer word, never persisted:
   * it is rebuilt on every rule pass, and the stage model cross-checks it
   * against the route still equaling the rule's device list, so a manual
   * change or a deleted rule takes the word away on its own. */
  ruleAppliedExes: Record<string, string>;
}

/** Reading the memory, putting it back, and taking one row out of it — plus
 * the routing rules the memory outranks. */
export interface MemoryActions {
  /** Read the remembered routes the backend persisted for earlier sessions. */
  loadRememberedRoutes: () => Promise<void>;
  /** Put the remembered route of every process that has no route back on.
   * A no-op until the device list, the process list and the memory have all
   * arrived, which is why every one of them calls it. */
  restoreRememberedRoutes: () => Promise<void>;
  /** Forget one executable's remembered route. */
  forgetRememberedRoute: (exeName: string) => Promise<void>;
  toggleAutoRemember: () => void;
  /** Read the stored routing rules. Arriving queues a rule pass like every
   * other input a rule application needs. */
  loadRouteRules: () => Promise<void>;
  /** Store one rule (upsert by id) and persist. A save that the backend
   * refuses (empty id, uncompilable regex) rolls the list back and raises. */
  saveRouteRule: (rule: RouteRule) => Promise<void>;
  /** Remove one rule and persist. Routes already applied by it stay — taking
   * them away unasked would be the app undoing a route on its own. */
  deleteRouteRule: (id: string) => Promise<void>;
  /** Apply every matched rule the memory does not already cover. Runs behind
   * `restoreRememberedRoutes` on the same assignment queue, so the more
   * specific layer has always had its chance first. */
  restoreRuleRoutes: () => Promise<void>;
}

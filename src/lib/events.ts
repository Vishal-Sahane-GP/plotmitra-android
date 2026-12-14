// Tiny app-wide event bus (the web app used window CustomEvents for the same thing).
type Handler<T> = (payload: T) => void;

function channel<T = void>() {
  const handlers = new Set<Handler<T>>();
  return {
    emit: (payload: T) => handlers.forEach((h) => h(payload)),
    on: (h: Handler<T>) => {
      handlers.add(h);
      return () => { handlers.delete(h); };
    },
  };
}

/** Plan selected when the plans popup opens */
export type PlanPick = 'basic' | 'pro';
export type FeedbackOpen = { rating?: string; source?: string };
/** Login finished: the number, and whether the Account page should open (login from the profile button) */
export type LoggedIn = { mobile: string; account: boolean };
/** An area drawn with the Measure tool, sent to Land Insights by "Check this area" */
/** The selected plot's boundary corners (lng/lat), handed to Measure when it opens */
export type MeasurePlot = { ring: [number, number][]; label: string };
export type CheckArea = { pts: [number, number][]; label: string };

export const events = {
  openFeedback: channel<FeedbackOpen>(),
  success: channel<void>(),   // a "good moment": report downloaded, plot saved…
  openLogin: channel<void>(),
  loggedIn: channel<LoggedIn>(),   // login finished (login screen → map: toast, and Account if asked)
  openPayment: channel<PlanPick | void>(),   // the plans popup; 'basic' selects Basic (Basic-tier features), else Pro
  mapTap: channel<void>(),    // any tap on the map (the search bar closes its result list)
  measureForInsights: channel<void>(),
  measurePlot: channel<MeasurePlot>(),   // Measure opened with a plot selected: its boundary, for "Use this plot's boundary"   // Land Insights → "Draw an area": Measure opens in Area mode
  checkArea: channel<CheckArea>(),        // Measure → "Check this area": Land Insights for the shape
};

// "Logged out" note for the Welcome screen: set by the Account page's Logout (not by account deletion or an
// expired login), read once when Welcome opens (it mounts after the logout, so an event would be missed)
let loggedOutNote = false;
export const noteLoggedOut = () => { loggedOutNote = true; };
export const takeLoggedOutNote = () => { const v = loggedOutNote; loggedOutNote = false; return v; };

export const openFeedback = (detail: FeedbackOpen = {}) => events.openFeedback.emit(detail);
export const notifySuccess = () => events.success.emit();

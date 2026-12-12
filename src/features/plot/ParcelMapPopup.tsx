/**
 * Tap helpers for cards drawn on the map as Markers (the searched-place card).
 *
 * The "Gut 260, Village · Get report" popup above the tapped plot was removed (2026-12-11): the plot
 * card above the nav bar (PlotPeekCard) took its place, with its PDF and Insights buttons.
 */
// A tap on a map card can also reach the map underneath (seen on device: the plot under the card got
// selected). PlotMap ignores map taps that come with a card press.
let lastPopupPress = 0;
const SAME_TAP_MS = 500;
export const popupPressedRecently = () => Date.now() - lastPopupPress < SAME_TAP_MS;
/** Call from the onPress of any card on the map (the searched-place card) */
export const markPopupPress = () => { lastPopupPress = Date.now(); };

import { createContext, useContext } from 'react';

/**
 * true once the animated splash has started fading out (or is gone). The screens under it are
 * already mounted while it plays, so entrance animations (Welcome) wait for this, as in the design.
 */
export const SplashLeftContext = createContext(true);

export const useSplashLeft = () => useContext(SplashLeftContext);

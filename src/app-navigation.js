export const APP_HISTORY_KEY = 'mitsukotobaScreen';

const APP_SCREENS = new Set(['onboarding','home','settings','why','about']);

export function appHistoryState(screen) {
  return { [APP_HISTORY_KEY]: screen };
}

export function resolveAppPopScreen(currentScreen, previousScreen, state) {
  const stateScreen = state?.[APP_HISTORY_KEY];
  if (APP_SCREENS.has(stateScreen)) return stateScreen;
  if (currentScreen === 'about' && APP_SCREENS.has(previousScreen)) return previousScreen;
  if (currentScreen === 'why') return previousScreen === 'onboarding' ? 'onboarding' : 'settings';
  if (currentScreen === 'settings') return 'home';
  return null;
}

export function shouldUseBrowserBack(currentScreen, state) {
  return state?.[APP_HISTORY_KEY] === currentScreen;
}

// Storage property access itself can throw in restricted browser contexts.
// Keep preferences usable during this page only; return actual persistence
// success so navigation guards never rely on temporary state.
export function createSafePreferenceStore(resolve,{historyFailClosed=false}={}){
  const fallback=new Map();
  return {
    getItem(key){
      key=String(key);
      if(fallback.has(key))return fallback.get(key);
      try{return resolve().getItem(key);}
      catch{return historyFailClosed&&key==='emma_history_enabled'?'false':null;}
    },
    setItem(key,value){
      key=String(key);value=String(value);
      try{resolve().setItem(key,value);fallback.delete(key);return true;}
      catch{fallback.set(key,historyFailClosed&&key==='emma_history_enabled'?'false':value);return false;}
    },
    removeItem(key){
      key=String(key);
      try{resolve().removeItem(key);fallback.delete(key);return true;}
      catch{fallback.set(key,null);return false;}
    }
  };
}

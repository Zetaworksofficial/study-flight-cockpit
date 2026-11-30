/* Focus Air — optional sign-in and session state.
 *
 * Design rules, deliberately boring:
 *   - The app is fully usable signed out. Nothing here gates studying.
 *   - Every session is a guest. role is always "guest"; there is no admin
 *     surface, no role escalation and no privileged API in the client.
 *   - The only thing kept is a local session record (name, email, provider).
 *     No server of ours exists to receive anything else.
 */
(function (global) {
  'use strict';

  var LS_SESSION = 'focusair.session';
  var FB_VERSION = '10.12.2';
  var fbAuth = null;
  var wiring = null;

  function readSession() {
    try {
      var raw = global.localStorage.getItem(LS_SESSION);
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (!s || typeof s !== 'object') return null;
      // Client-side role check, and it always resolves to guest.
      s.role = 'guest';
      return s;
    } catch (e) {
      return null;
    }
  }

  function writeSession(next) {
    try {
      if (next) global.localStorage.setItem(LS_SESSION, JSON.stringify(next));
      else global.localStorage.removeItem(LS_SESSION);
    } catch (e) { /* private mode: session stays in memory only */ }
    state.session = next || null;
    global.dispatchEvent(new CustomEvent('focusair:session', { detail: state.session }));
    return state.session;
  }

  var state = { session: readSession() };

  function guestSession() {
    return { mode: 'guest', role: 'guest', name: 'Guest', email: '', uid: '', since: Date.now() };
  }

  function continueAsGuest() {
    return writeSession(guestSession());
  }

  function session() {
    return state.session || guestSession();
  }

  function isSignedIn() {
    var s = state.session;
    return !!(s && (s.mode === 'google' || s.mode === 'apple'));
  }

  function hasAdmin() { return false; }

  function can(action) { return action === 'study'; }

  function configured() {
    var cfg = global.FOCUS_AIR_AUTH || {};
    return !!(cfg.apiKey && cfg.authDomain && cfg.projectId && cfg.appId);
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var el = document.createElement('script');
      el.src = src;
      el.async = true;
      el.onload = function () { resolve(); };
      el.onerror = function () { reject(new Error('Failed to load ' + src)); };
      document.head.appendChild(el);
    });
  }

  function notConfigured() {
    var err = new Error('not-configured');
    err.code = 'not-configured';
    err.message = 'Google and Apple sign-in are not configured on this deployment yet. Guest access works now.';
    return err;
  }

  function ensureAuth() {
    if (fbAuth) return Promise.resolve(fbAuth);
    if (!configured()) return Promise.reject(notConfigured());
    return loadScript('https://www.gstatic.com/firebasejs/' + FB_VERSION + '/firebase-app-compat.js')
      .then(function () {
        return loadScript('https://www.gstatic.com/firebasejs/' + FB_VERSION + '/firebase-auth-compat.js');
      })
      .then(function () {
        if (!global.firebase || !global.firebase.auth) throw notConfigured();
        if (!global.firebase.apps.length) global.firebase.initializeApp(global.FOCUS_AIR_AUTH);
        fbAuth = global.firebase.auth();
        try { fbAuth.setPersistence(global.firebase.auth.Auth.Persistence.LOCAL); } catch (e) { /* ignore */ }
        return fbAuth;
      });
  }

  function adopt(user, mode) {
    var name = (user && (user.displayName || (user.email || '').split('@')[0])) || 'Guest';
    return writeSession({
      mode: mode,
      role: 'guest',              // never derived from the provider
      name: String(name).slice(0, 80),
      email: String((user && user.email) || '').slice(0, 160),
      uid: String((user && user.uid) || '').slice(0, 128),
      since: Date.now()
    });
  }

  function signIn(kind) {
    return ensureAuth().then(function (auth) {
      var fb = global.firebase;
      var provider;
      if (kind === 'apple') {
        provider = new fb.auth.OAuthProvider('apple.com');
        provider.addScope('email');
        provider.addScope('name');
      } else {
        provider = new fb.auth.GoogleAuthProvider();
        provider.addScope('email');
        provider.setCustomParameters({ prompt: 'select_account' });
      }
      return auth.signInWithPopup(provider).then(function (cred) {
        return adopt(cred && cred.user, kind === 'apple' ? 'apple' : 'google');
      });
    });
  }

  function signOut() {
    var done = function () {
      try { global.localStorage.removeItem(LS_SESSION); } catch (e) { /* ignore */ }
      state.session = null;
      global.dispatchEvent(new CustomEvent('focusair:session', { detail: null }));
    };
    if (fbAuth) {
      return fbAuth.signOut().then(done, done);
    }
    done();
    return Promise.resolve();
  }

  function init() {
    if (wiring || !configured()) return;
    wiring = true;
    ensureAuth().then(function (auth) {
      auth.onAuthStateChanged(function (user) {
        if (!user) {
          if (isSignedIn()) writeSession(guestSession());
          return;
        }
        if (!isSignedIn()) {
          adopt(user, user.providerData && user.providerData[0] &&
            user.providerData[0].providerId === 'apple.com' ? 'apple' : 'google');
        }
      });
    }).catch(function () { wiring = false; });
  }

  global.FocusAirAuth = {
    LS_SESSION: LS_SESSION,
    init: init,
    configured: configured,
    session: session,
    isSignedIn: isSignedIn,
    continueAsGuest: continueAsGuest,
    signIn: signIn,
    signInWithGoogle: function () { return signIn('google'); },
    signInWithApple: function () { return signIn('apple'); },
    signOut: signOut,
    hasAdmin: hasAdmin,
    can: can
  };
})(window);

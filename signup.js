/* Focus Air — signup page wiring. */
(function () {
  'use strict';

  var auth = window.FocusAirAuth;
  var els = {
    card: document.getElementById('authCard'),
    providers: document.getElementById('providerList'),
    google: document.getElementById('googleBtn'),
    apple: document.getElementById('appleBtn'),
    guest: document.getElementById('guestBtn'),
    status: document.getElementById('authStatus'),
    signedIn: document.getElementById('signedInCard'),
    signedInTitle: document.getElementById('signedInTitle'),
    signedInBody: document.getElementById('signedInBody'),
    signedInMeta: document.getElementById('signedInMeta'),
    signedInStatus: document.getElementById('signedInStatus'),
    signOut: document.getElementById('signOutBtn')
  };

  function setStatus(el, message, tone) {
    if (!el) return;
    el.textContent = message || '';
    if (tone) el.setAttribute('data-tone', tone);
    else el.removeAttribute('data-tone');
  }

  function busy(on) {
    [els.google, els.apple, els.guest].forEach(function (btn) {
      if (btn) btn.disabled = !!on;
    });
  }

  function providerName(mode) {
    if (mode === 'google') return 'Google';
    if (mode === 'apple') return 'Apple';
    return 'Guest';
  }

  function render() {
    var s = auth.session();
    var signedIn = auth.isSignedIn();
    if (els.signedIn) els.signedIn.hidden = !signedIn;
    if (els.providers) els.providers.hidden = !!signedIn;

    if (signedIn) {
      if (els.signedInTitle) els.signedInTitle.textContent = 'Signed in as ' + s.name;
      if (els.signedInBody) {
        els.signedInBody.textContent = 'Your account is a guest account: ' +
          'it can study, save local materials and read its own logbook. It has no admin access and no access to anyone else\'s work.';
      }
      if (els.signedInMeta) {
        els.signedInMeta.textContent = [
          providerName(s.mode),
          s.email || 'no email shared',
          'ROLE ' + String(s.role || 'guest').toUpperCase(),
          'ADMIN false'
        ].join(' · ');
      }
      return;
    }

    if (!auth.configured()) {
      setStatus(els.status,
        'Google and Apple sign-in are not switched on for this deployment yet. Guest access works right now and gives you the whole app.',
        '');
      if (els.google) els.google.disabled = true;
      if (els.apple) els.apple.disabled = true;
      return;
    }
    setStatus(els.status, 'Signing in is optional. Guest access needs no account.', '');
  }

  function explain(err) {
    var code = (err && err.code) || '';
    if (code === 'not-configured') {
      return 'Google sign-in is not configured on this deployment. Use guest access — nothing is locked.';
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return 'Sign-in window closed. You can try again or continue as guest.';
    }
    if (code === 'auth/popup-blocked') {
      return 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.';
    }
    if (code === 'auth/unauthorized-domain') {
      return 'This domain is not authorised for sign-in yet. Continue as guest.';
    }
    if (code === 'auth/operation-not-allowed') {
      return 'This provider is not enabled for the project yet. Continue as guest.';
    }
    return (err && err.message) ? String(err.message) : 'Sign-in did not complete. You can continue as guest.';
  }

  function start(kind) {
    if (!auth) return;
    busy(true);
    setStatus(els.status, 'Opening ' + (kind === 'apple' ? 'Apple' : 'Google') + '…', '');
    auth.signIn(kind).then(function () {
      busy(false);
      setStatus(els.status, 'Signed in. Opening the flight deck…', 'ok');
      window.setTimeout(function () { window.location.href = 'index.html'; }, 550);
    }).catch(function (err) {
      busy(false);
      // A blocked pop-up leaves the page usable; re-enable the buttons.
      if (els.google) els.google.disabled = !auth.configured();
      if (els.apple) els.apple.disabled = !auth.configured();
      if (err && err.code === 'not-configured') {
        if (els.google) els.google.disabled = true;
        if (els.apple) els.apple.disabled = true;
      }
      setStatus(els.status, explain(err), 'error');
      render();
    });
  }

  if (els.google) els.google.addEventListener('click', function () { start('google'); });
  if (els.apple) els.apple.addEventListener('click', function () { start('apple'); });

  if (els.guest) {
    els.guest.addEventListener('click', function () {
      if (!auth) { window.location.href = 'index.html'; return; }
      auth.continueAsGuest();
      window.location.href = 'index.html';
    });
  }

  if (els.signOut) {
    els.signOut.addEventListener('click', function () {
      if (!auth) return;
      setStatus(els.signedInStatus, 'Signing out…', '');
      auth.signOut().then(function () {
        setStatus(els.signedInStatus, 'Signed out. You are browsing as a guest.', 'ok');
        render();
      });
    });
  }

  window.addEventListener('focusair:session', render);
  render();
  if (auth) auth.init();
})();

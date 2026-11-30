/* Focus Air — boot sequence for the app shell. Kept as a file (not inline)
   so the deploy can run without 'unsafe-inline' in the script CSP. */
(function () {
  'use strict';

  window.App.init();
  window.Whiteboard.init();
  window.Rooms.init();
  window.Tutor.init();
  window.Materials.init();

  function label() {
    var btn = document.getElementById('accountBtn');
    var text = document.getElementById('accountLabel');
    var auth = window.FocusAirAuth;
    if (!btn || !auth) return;
    var s = auth.session();
    if (auth.isSignedIn()) {
      btn.classList.add('is-signed-in');
      if (text) text.textContent = s.name || 'Signed in';
      btn.title = 'Signed in with ' + (s.mode === 'apple' ? 'Apple' : 'Google') + ' · guest role';
      btn.setAttribute('href', 'signup.html');
    } else {
      btn.classList.remove('is-signed-in');
      if (text) text.textContent = 'Guest';
      btn.title = 'Browsing as guest · sign up is optional';
    }
  }

  if (window.FocusAirAuth) {
    window.FocusAirAuth.init();
    window.addEventListener('focusair:session', label);
    label();
  }
})();

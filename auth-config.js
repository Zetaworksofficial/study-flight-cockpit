/* Focus Air — public sign-in configuration.
 *
 * These values are PUBLIC by design (Firebase web config ships to the browser).
 * Never put a client secret, service-account key or admin token in this file.
 *
 * To switch Google and Apple sign-in on:
 *   1. Create a Firebase project, add a Web app, paste its config below.
 *   2. Authentication > Sign-in method: enable Google and Apple.
 *   3. Authentication > Settings > Authorized domains: add the Vercel domain.
 *   4. Apple: add the Service ID / redirect URI in Firebase, and re-enable
 *      "Apple" under sign-in methods.
 *
 * While these fields are empty the signup page still works: it explains that
 * provider sign-in is not configured and offers guest access, which is the
 * default for every visitor anyway.
 */
window.FOCUS_AIR_AUTH = {
  apiKey: "",
  authDomain: "",
  projectId: "",
  appId: "",
  messagingSenderId: ""
};

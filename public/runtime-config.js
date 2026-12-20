(function () {
  var enabled = true;
  try {
    var saved = window.localStorage.getItem('bazarara_firebase_enabled');
    if (saved === '0') enabled = false;
    else if (saved === '1') enabled = true;
  } catch (e) {}
  window.__BAZARARA_FIREBASE_ENABLED__ = enabled;
})();

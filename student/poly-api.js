// On-demand App Check, using the same public site key as Ans Key. Do not
// initiate auth or pass Firebase credentials between website origins.
(function () {
  'use strict';
  const endpoint = 'https://us-central1-mathgen--app.cloudfunctions.net/ansKeyLiveClass';
  let appCheck;
  function verified() {
    if (!appCheck) appCheck = new Promise((resolve,reject) => {
      function ready() {
        try {
          const check = firebase.appCheck();
          check.activate('6Le98gwtAAAAAAzkjJTZXFM5D8tpjx_P4rtRuhuH', false);
          resolve(check);
        } catch (e) { reject(e); }
      }
      if (firebase.appCheck) return ready();
      const script = document.createElement('script');
      script.src = 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-check-compat.js';
      script.onload = ready;
      script.onerror = () => reject(new Error('Cannot verify this device.'));
      document.head.appendChild(script);
    }).catch(error => { appCheck = null; throw error; });
    return appCheck.then(check => check.getToken(false));
  }
  async function request(op,index,revision) {
    const user = window.firebase?.auth().currentUser;
    if (!user || user.isAnonymous) throw new Error('Sign in to My Polymath.');
    const [token,check] = await Promise.all([user.getIdToken(),verified()]);
    const guard = () => {
      if (user !== firebase.auth().currentUser) throw new Error('Your account changed.');
    };
    guard();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(endpoint,{
        method:'POST', signal:controller.signal, cache:'no-store',
        headers:{'Content-Type':'application/json','Authorization':'Bearer '+token,'X-Firebase-AppCheck':check.token},
        body:JSON.stringify({action:'fruits',op,index,revision})
      });
      const data = await response.json();
      guard();
      if (!response.ok || data.error) throw new Error(data.error?.message || 'Refresh your account and try again.');
      return data;
    } finally { clearTimeout(timeout); }
  }
  window.PolyAPI = { request };
})();

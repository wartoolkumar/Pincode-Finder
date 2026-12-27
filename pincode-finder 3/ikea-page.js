// Runs in IKEA's own page. When stores.js opens a hidden product page, this passes on
// the answer that page gets from IKEA about home delivery. It sends nothing itself.
(() => {
  if (window.__pincodeFinderWatch) return;
  window.__pincodeFinderWatch = true;

  function listen(frame) {
    const inner = frame.contentWindow;
    if (!inner) return true; // the frame has been removed
    if (inner.location.href === 'about:blank' || inner.__pincodeFinderWatch) return false;
    inner.__pincodeFinderWatch = true;
    const ask = inner.fetch;
    inner.fetch = async function (...args) {
      const res = await ask.apply(this, args);
      const url = String(args[0]?.url || args[0]);
      const code = url.includes('/availabilities/') && new URL(url, location.href).searchParams.get('zip');
      if (code) {
        res.clone().text().then((body) => {
          if (!frame.isConnected) return;
          document.dispatchEvent(new CustomEvent('pincode-finder-heard', { detail: JSON.stringify({ code, status: res.status, body }) }));
        });
      }
      return res;
    };
    return true;
  }

  addEventListener('pincode-finder-watch', (e) => {
    const frame = e.target;
    // Messages are used because timers in a background tab are slowed down.
    const { port1, port2 } = new MessageChannel();
    const until = Date.now() + 20000;
    port1.onmessage = () => {
      if (!listen(frame) && Date.now() < until) port2.postMessage(0);
    };
    port2.postMessage(0);
  }, true);
})();

// Fetches files the page itself is blocked from reading (e.g. a redirect to files.pesuacademy.com).
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg.url?.startsWith('https://www.pesuacademy.com/')) return;
  (async () => {
    const res = await fetch(msg.url, { credentials: 'include' });
    const bytes = new Uint8Array(await res.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
    reply({ status: res.status, headers: [...res.headers], data: btoa(binary) });
  })().catch(e => reply({ error: e.message }));
  return true;
});


// The new worker is only offered after the entire app shell passed verification.
function watchAppUpdates(registration: ServiceWorkerRegistration) {
  const dialog = document.querySelector<HTMLDialogElement>('#app-update');
  const show = document.querySelector<HTMLButtonElement>('#show-update');
  const now = document.querySelector<HTMLButtonElement>('#update-now');
  const later = document.querySelector<HTMLButtonElement>('#update-later');
  const error = document.querySelector<HTMLElement>('#update-error');
  const workers = navigator.serviceWorker;
  let busy = false,
    applying = false,
    offered: ServiceWorker | null = null,
    timeout: number;
  const candidate = () => (registration.waiting && workers.controller ? registration.waiting : null);

  function offer() {
    const next = candidate();
    show.hidden = !next;
    show.disabled = busy;
    if (!next || busy || applying || offered === next || document.hidden) return;
    if (document.body.matches('.starting,.placing-pin') || document.querySelector('dialog[open]'))
      return;
    offered = next;
    error.hidden = true;
    dialog.showModal();
  }
  function watch(worker: ServiceWorker | null) {
    if (!worker) return;
    worker.addEventListener('statechange', offer);
  }
  registration.addEventListener('updatefound', () => watch(registration.installing));
  watch(registration.installing);
  document.addEventListener('close', offer, true);
  new MutationObserver(offer).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  show.onclick = () => {
    if (!candidate() || busy) return;
    offered = candidate();
    error.hidden = true;
    dialog.showModal();
  };
  later.onclick = () => dialog.close();
  dialog.addEventListener('cancel', (event) => {
    if (applying) event.preventDefault();
  });
  workers.addEventListener('controllerchange', () => {
    if (applying) {
      clearTimeout(timeout);
      location.reload();
      return;
    }
    // Another tab accepted. Never reload this tab without its user's consent.
    if (dialog.open) dialog.close();
    show.hidden = true;
  });
  function failed() {
    applying = false;
    now.disabled = later.disabled = false;
    now.textContent = '다시 시도';
    error.textContent = '업데이트를 마치지 못했어요. 다시 시도해 주세요.';
    error.hidden = false;
  }
  now.onclick = () => {
    if (busy || applying) return;
    const worker = candidate();
    if (!worker) {
      dialog.close();
      return;
    }
    applying = true;
    error.hidden = true;
    now.disabled = later.disabled = true;
    now.textContent = '업데이트 중…';
    timeout = setTimeout(failed, 15000);
    try {
      worker.postMessage({ type: 'APPLY_UPDATE' });
    } catch {
      clearTimeout(timeout);
      failed();
    }
  };
  // Recheck when returning to a long-lived home-screen app or reconnecting.
  function check() {
    offer();
    if (
      !document.hidden &&
      navigator.onLine &&
      !registration.installing &&
      !registration.waiting &&
      !applying
    ) {
      registration.update().catch(() => {
        /* Keep the installed version offline. */
      });
    }
  }
  window.addEventListener('online', check);
  document.addEventListener('visibilitychange', check);
  offer();
  return {
    setBusy(value: boolean) {
      busy = value;
      offer();
    },
  };
}

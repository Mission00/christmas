async function authenticate(url, password) {
  const response = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.authorized) throw new Error(result.error || '暂时无法登录。');
}

function bindLogin(form, submit) {
  const input = form.querySelector('#studio-password');
  const status = form.querySelector('#login-status');
  const button = form.querySelector('#login-button');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = '';
    try { await submit(input.value); }
    catch (error) {
      status.textContent = error.message === 'Failed to fetch' ? '网络连接失败，请重试。' : error.message;
    } finally { button.disabled = false; }
  });
}

const entry = document.querySelector('[data-studio-entry]');
if (entry) bindLogin(entry, async password => {
  await authenticate(entry.action, password);
  window.location.reload();
});

export function connectStudio(assetUrl) {
  const dialog = document.getElementById('login-dialog');
  const form = document.getElementById('login-form');
  const input = form.querySelector('#studio-password');
  const status = form.querySelector('#login-status');
  let waiting;

  function signIn() {
    if (waiting) return waiting.promise;
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    waiting = { promise, resolve, authorized: false };
    dialog.showModal();
    input.focus();
    return promise;
  }

  dialog.addEventListener('close', () => {
    form.reset();
    status.textContent = '';
    waiting?.resolve(waiting.authorized);
    waiting = undefined;
  });

  bindLogin(form, async password => {
    const attempt = waiting;
    if (!attempt) return;
    try { await authenticate(assetUrl('api/studio/session'), password); }
    catch (error) { if (waiting === attempt) throw error; return; }
    if (waiting !== attempt) return;
    attempt.authorized = true;
    dialog.close();
  });

  return async function request(path, options) {
    const url = assetUrl(path);
    if (options?.body instanceof FormData) {
      const sessionResponse = await fetch(assetUrl('api/studio/session'));
      if (!sessionResponse.ok) throw new Error('暂时无法确认工作室状态。');
      const session = await sessionResponse.json();
      if (!session.authorized && !await signIn()) return null;
    }
    let response = await fetch(url, options);
    if (response.status === 401) {
      if (!await signIn()) return null;
      response = await fetch(url, options);
    }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || '操作失败，请稍后重试。');
    return result;
  };
}

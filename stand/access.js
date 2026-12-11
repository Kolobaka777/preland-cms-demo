const form = document.getElementById('access');
const input = document.getElementById('code');
const loading = document.getElementById('loading');
const status = document.getElementById('access-status');
const open = document.getElementById('open');

try {
  const response = await fetch(new URL('./current.json', import.meta.url), { cache: 'no-store' });
  if (!response.ok) throw new Error();
  const { entry, expiresAt } = await response.json();
  const target = new URL(entry);
  if (target.protocol !== 'https:' || target.username || target.password || target.hash) throw new Error();
  const expiration = Date.parse(expiresAt);
  if (!Number.isFinite(expiration) || Date.now() >= expiration) {
    loading.textContent = 'Срок доступа к тестовому стенду истёк.';
  } else {
    open.href = target.href;
    open.hidden = false;
    form.hidden = false;
    loading.hidden = true;
    form.addEventListener('submit', event => {
      event.preventDefault();
      let code = input.value.trim();
      try {
        const invitation = new URL(code);
        if (invitation.origin === target.origin) code = new URLSearchParams(invitation.hash.slice(1)).get('access') || '';
      } catch {
        // A raw invitation code is also accepted.
      }
      if (!/^[A-Za-z0-9_-]{43}$/.test(code)) {
        status.textContent = 'Вставьте код доступа целиком или вставьте ссылку-приглашение.';
        input.focus();
        return;
      }
      const destination = new URL(target);
      destination.hash = new URLSearchParams({ access: code }).toString();
      input.value = '';
      location.assign(destination.href);
    });
  }
} catch {
  loading.textContent = 'Подключение к стенду пока недоступно.';
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const brl = (cents) => 'R$ ' + (cents / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
/** Layout base. user = { name, role } | null */
export function layout(title, body, user = null) {
  const nav = user
    ? `<span>${esc(user.name)}</span> ${user.role === 'organizer' ? '<a href="/organizer/events">Meus eventos</a>' : '<a href="/my-tickets">Meus ingressos</a>'}
       <form method="post" action="/logout" style="display:inline"><button>Sair</button></form>`
    : '<a href="/login">Entrar</a> <a href="/register">Criar conta</a>';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(title)} · Catraca</title></head>
<body><header><a href="/">Catraca</a> ${nav}</header><main>${body}</main></body></html>`;
}

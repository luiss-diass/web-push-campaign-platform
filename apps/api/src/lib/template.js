/**
 * Renderiza placeholders {{name}}, {{first_name}}, {{city}} e {{payload.chave}}.
 * Placeholders sem valor viram string vazia e espaços duplicados são normalizados.
 */
export function renderTemplate(text, { contact = {}, payload = {} } = {}) {
  const firstName = (contact.name || '').split(' ')[0];
  const vars = { name: contact.name, first_name: firstName, city: contact.city, plan: contact.plan };
  return String(text)
    .replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key) => {
      const value = key.startsWith('payload.') ? payload?.[key.slice(8)] : vars[key];
      return value === undefined || value === null ? '' : String(value);
    })
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.!?])/g, '$1')
    .trim();
}
